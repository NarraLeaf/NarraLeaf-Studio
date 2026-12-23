import { unpatchedFsPromises as fs } from "../../../../utils/unpatchedFs";
import { X509Certificate } from "crypto";
import os from "os";
import path from "path";
import { shell } from "electron";
import type {
    VcsAvailability,
    VcsBlobRequest,
    VcsCheckpointReason,
    VcsCommitOptions,
    VcsCommitResult,
    VcsConflictChoice,
    VcsHistoryEntry,
    VcsMergeCompletion,
    VcsMergeDecision,
    VcsMergeDocument,
    VcsMergePerChangeDecision,
    VcsMergeResolveResult,
    VcsMergeSideChoice,
    VcsMergeState,
    VcsPasswordSignInOutcome,
    VcsBrowserSignInOutcome,
    VcsDeviceSignInStart,
    VcsBrowserCallbackOutcome,
    VcsProjectServerSession,
    VcsPublishOutcome,
    VcsRepositoryInfo,
    VcsPushResult,
    VcsRestoreOptions,
    VcsRestoreResult,
    VcsRevisionDiffResult,
    VcsRevisionKind,
    VcsServerDescription,
    VcsServerProbe,
    VcsServerSession,
    VcsSessionUse,
    VcsStatus,
    VcsSyncResult,
    VcsSyncState,
    VcsThreeWayResult,
    VcsWorkingFileRequest,
    VcsWorkingTreeDiffResult,
} from "@shared/types/vcs";
import { DEFAULT_PUBLISH_LINEAGE_RULE } from "@shared/types/vcs";
import { composeVcsIdentity, isVcsRemoteConfigured, parseVcsRemoteUrl, VcsErrorCode, vcsSignInRequired } from "@shared/types/vcs";
import {
    composeRestoreMessage,
    VCS_CHECKPOINT_MESSAGES,
    VCS_DEFAULT_COMMIT_MESSAGE,
    VCS_DEFAULT_MERGE_MESSAGE,
    VCS_LIVE_SESSION_MESSAGE,
} from "@shared/vcs/systemRevisionMessage";
import { BaseApp } from "../../baseApp";
import { Manager } from "../manager";
import { getVcsAvailability, requireVcsBackend, type VcsBackend } from "./backend";
import { readProjectConfigFromDir } from "../../utils/projectConfigFile";
import { directoryHoldsNothing } from "../../utils/directoryHoldsNothing";
// Type-only: erased at compile time, so no Lore module is reachable from here
// at load time. See backend.ts for why that matters.
import type { LoreGlobals, LoreHex, StoreHandle } from "./lore";
import type { InitRepositoryOptions } from "./repository";
// Type-only for the same reason: `revisionReader` reaches the binding, and only its shapes are
// wanted here.
import type { RevisionFileEntry } from "./revisionReader";
// Value imports, and safe to be ones for the same reason as the two below: pure policy over bytes,
// with the reader imported for types alone. `documentDiff` is also where the main process picks up
// `@shared/documents/specs`, so this edge is what populates the document registry in this process.
import { diffRevisions } from "./diff/revisionDiff";
import { markStampOnlyChanges } from "./diff/stampOnlyChanges";
import { diffWorkingTree } from "./diff/workingTreeDiff";
// Value import, and safe to be one: this module only touches `fs` and the working-set predicate,
// and imports the reader for types alone.
import { materializeRevisionSnapshot, type RevisionSnapshotResult } from "./revisionSnapshot";
// Same argument: policy plus `fs`, with the reader imported for types alone.
import { applyRevisionRestore, planRevisionRestore, readWorkingSetPaths } from "./revisionRestore";
// Same argument again: `fs` and the working-set predicate, and no backend anywhere in it.
import { readWorkingSetFile } from "./workingFile";
// Same again: a child process and `fs`, with no backend in it. It is a value import
// because trusting an authority happens on a failed sign-in, which is not a cold path.
import {
    authorityDirectory,
    authorityInstallPlan,
    readAuthorityHost,
    rememberAcceptedAuthority,
    runAuthorityInstall,
} from "./authorityTrust";
import { AuthorityTrustRequests, fingerprintKey, type AuthorityTrustRequest } from "./authorityTrustRequests";
import { configureLoreAuthStore } from "./loreAuthStore";
// Value import, and safe to be one for the same reason: `tls` and `https` and the module
// above, with nothing of Lore's in it. It is not behind the plug either, because asking an
// address what it is has to work on a host that has no backend to sign anything in.
import { hostOfDescribedAddress, probeVcsServer, serverAddressForAuthUrl } from "./serverDiscovery";
// Two plain file reads and nothing of Lore's, which is the whole reason it exists: the
// repository id of a project that has not been opened has to be readable without taking
// the exclusive lock on it.
import { readRemoteOrigin, readRepositoryId } from "./localRepositories";
import { signInWithPassword } from "./serverPassword";
import {
    createServerProjectOverSession,
    listServerProjectsOverSession,
    type TeamSessionCall,
} from "./serverProjectsSession";
import {
    forgetServerRefreshToken,
    forgetServerToken,
    recallServerRefreshToken,
    recallServerToken,
    rememberServerRefreshToken,
    rememberServerToken,
} from "./serverTokens";
import { completeBrowserSignIn, refreshWithServer, signInPageOpener, signInWithBrowser, signInWithDevice, tokenExpiry, type ServerDeviceCode, type ServerOAuthResult } from "./serverOAuth";
import { portAnswers } from "./portAnswers";
import { keptTokenIsFor } from "./tokenAddress";
// Pure policy over the global state, with nothing of Lore's in it: which project may act as which
// account. See that module's header for the rule.
import {
    readSessionUses,
    SESSION_USES_KEY,
    sessionStanding,
    sessionUseProjectKey,
    sessionUsers,
    shouldAskForSessionUse,
    withoutSessionUse,
    withoutSessionUsesAt,
    withSessionUse,
    type SessionAskMode,
    type SessionStanding,
} from "./serverSessionScope";
import { projectDistrustedRefusal } from "../../utils/projectTrustGate";
import { normalizeProjectPath } from "@shared/utils/recentProject";
import { UNCONFIGURED_IDENTITY } from "@shared/vcs/unconfiguredIdentity";

/**
 * Owns Lore state for open projects.
 *
 * Two invariants shape this class:
 *
 * 1. **Optional backend.** Version control is a capability Studio may not have
 *    on a given host (no macOS Intel or Windows ARM64 native build). Nothing
 *    here imports the backend at module scope; it is loaded on demand through
 *    `backend.ts` and every entry point degrades instead of crashing.
 *
 * 2. **Keyed per project, never a singleton.** Studio is one-project-one-window
 *    and a singleton runtime silently makes the second open project fight the
 *    first (the mistake DevModeManager shipped and had to undo). Compounding it,
 *    Lore's repository lock is exclusive and *blocking* - a singleton would not
 *    race, it would deadlock. Every entry point takes a projectPath.
 *
 * Store handles are opened lazily and reused: reopening per call defeats the
 * local fragment cache the diff path depends on.
 */

/** What one revision says about itself, as the backend answers it. */
type RevisionDetails = Awaited<ReturnType<VcsBackend["readRevisionDetails"]>>;

interface VcsSession {
    /** Repository root on disk. For now this is the project directory itself. */
    root: string;
    store: StoreHandle;
    /** Repository (partition) id, hex. Learned on first use. */
    repositoryId: LoreHex;
    globals: LoreGlobals;
    /**
     * The origin of this project's server, or null when it has none.
     *
     * Read once, on opening the session, because it decides two things every write in this
     * class needs: which signed-in account (if any) authors a revision, and which account id
     * the calls that reach the network carry. A pure local read of the repository's own config,
     * and it cannot go stale under us - {@link VcsManager.setRemote} closes the session around
     * every change to it, for a different reason that happens to guarantee this one too.
     */
    remoteOrigin: string | null;
    /**
     * What each revision already said about itself, remembered for the life of the session.
     *
     * Revisions are IMMUTABLE, so this cannot go stale - and it is what makes the rail's paging
     * affordable. There is no cursor verb in the backend (`readRevisionGraph(globals, limit)` is
     * the whole history surface), so "show older versions" re-reads with a larger limit: the fifth
     * press asks for 250 revisions to gain 50 new ones. Details cost ONE CALL PER REVISION taken in
     * turn (see {@link VcsManager.getHistory}), so without this that press pays 250 of them.
     *
     * **Details only, never the graph.** A new commit changes the graph and cannot change what an
     * existing revision already recorded, which is exactly the line between what may be cached here
     * and what may not.
     *
     * Bounded by how far the author actually paged, and dropped with the session in
     * {@link VcsManager.closeProject}.
     */
    details: Map<LoreHex, RevisionDetails>;
    /**
     * Comparisons between two revisions, keyed `from..to`.
     *
     * Cacheable for exactly the reason {@link details} is: **both revisions are immutable**, so
     * the answer cannot go stale. The line this draws is the same one that keeps the graph out of
     * {@link details} - anything anchored to the working tree or to a moving head must not be here,
     * and {@link VcsManager.diffWorkingTree} therefore has no cache at all.
     *
     * Bounded, unlike {@link details}, because an entry is not a handful of metadata: it is up to
     * 200 changes for each of up to 2000 documents, and an author stepping through a long history
     * would otherwise accumulate all of it for the life of the window.
     */
    diffs: Map<string, VcsRevisionDiffResult>;
}

/**
 * Have one project's window write out every auto-save it still owes, and wait.
 *
 * Injected rather than reached for, because only the window layer can do it and this
 * manager deliberately holds a `BaseApp`. A commit with this missing would still work
 * and would still be wrong: the revision would describe a document that is about to
 * change, which is the one failure the pipeline's ordering exists to prevent.
 *
 * Must not throw. A workspace that cannot flush is a reason to log, not a reason to
 * refuse the author their commit.
 */
export type PendingSaveFlush = (projectPath: string) => Promise<void>;

/**
 * Ask the author whether one project uses the sign-in this installation holds for its server.
 *
 * Injected for the reason {@link PendingSaveFlush} is: only the window layer can put a question
 * on screen, and this manager holds a `BaseApp`. The answer must come from a window that does not
 * render the project - the project's own content is in the workspace, and a question it could
 * answer is not a question - which is why this is a function the host implements rather than
 * anything a renderer can call.
 *
 * `true` and `false` are answers and are recorded. `null` is a window closed without one: nothing
 * is recorded, the request goes ahead without the sign-in, and the next request asks again.
 */
export type ServerSessionAsker = (request: {
    projectPath: string;
    session: VcsServerSession;
}) => Promise<boolean | null>;

/**
 * A server asked for a sign-in this project does not use, though this installation holds one.
 *
 * Never asked about, or answered no. Coded so the rail can say that - and point at the one row that
 * changes it - where the backend's own sentence (`No token stored`) reads as though nobody had ever
 * signed in. The backend's sentence is kept as the message, for the log and for anything that
 * matches on it.
 */
export class VcsSignInUnusedError extends Error {
    readonly code = VcsErrorCode.SignInUnused;

    constructor(detail: string) {
        super(detail);
        this.name = "VcsSignInUnusedError";
    }
}

/**
 * A device sign-in asked for while another window's is still waiting to be approved.
 *
 * The sentence is for the log. The dialog that asked draws it as a sign-in that could not begin.
 */
export class VcsDeviceSignInElsewhereError extends Error {
    constructor() {
        super("Another window is waiting for a device sign-in to be approved; a second one was not begun.");
        this.name = "VcsDeviceSignInElsewhereError";
    }
}

/**
 * A window, as far as a device sign-in is concerned: an identity, and a way to ask whether it has
 * gone. The second is a second line - a closing window ends its sign-in (`endDeviceSignInOf`) - for
 * a window that went without that being heard.
 */
export type DeviceSignInWindow = object & { isClosed?: () => boolean };

function windowHasGone(window: DeviceSignInWindow): boolean {
    try {
        return window.isClosed?.() === true;
    } catch {
        // A window that cannot say is one that is no longer there to ask.
        return true;
    }
}

/**
 * A request about a server, from a project that is not trusted.
 *
 * The address such a request reaches is the one the project's own `.lore/config.toml` names, so it
 * belongs with the other things an untrusted project may not make Studio do. Coded so the interface
 * can say it the way every other control that stops for an untrusted project does.
 */
export class VcsProjectDistrustedError extends Error {
    readonly code = VcsErrorCode.ProjectDistrusted;

    constructor(message: string) {
        super(message);
        this.name = "VcsProjectDistrustedError";
    }
}

/**
 * What Studio writes when nobody typed a message.
 *
 * The literals live in `@shared/vcs/systemRevisionMessage` rather than here, and the reason is worth
 * keeping in view: the bytes are STILL English and still permanent repository content - that
 * decision has not changed - but the rail now recognises these exact sentences and reads them back
 * in the author's language. Two copies of the wording would mean a checkpoint that quietly reverted
 * to English the day one of them was reworded, so there is one copy and both processes import it.
 */
const CHECKPOINT_MESSAGES = VCS_CHECKPOINT_MESSAGES;

const DEFAULT_COMMIT_MESSAGE = VCS_DEFAULT_COMMIT_MESSAGE;

const DEFAULT_MERGE_MESSAGE = VCS_DEFAULT_MERGE_MESSAGE;

/**
 * The two sides a path can be taken from, in the order they are applied.
 *
 * A constant rather than a literal in the loop so the two choices cannot drift from
 * {@link VcsMergeSideChoice} - adding a third whole-side verb upstream is then a type error here
 * rather than a side that is silently never applied.
 */
const MERGE_SIDES: readonly VcsMergeSideChoice[] = ["mine", "theirs"];

/** Tier two, told apart from tier one by the one value {@link MERGE_SIDES} cannot hold. */
function isPerChangeDecision(decision: VcsMergeDecision): decision is VcsMergePerChangeDecision {
    return decision.choice === "per-change";
}

/** How much of a revision id names it in a commit message when the caller had no label. */
const RESTORE_MESSAGE_HASH_LENGTH = 12;

/**
 * Size ceiling on one document read out of a revision, when the caller did not name the
 * paths it wants.
 *
 * Generous on purpose - a story document with a few thousand blocks is well under it -
 * and it exists only to keep a mis-selected asset out of the batch. Anything genuinely
 * larger has to be asked for by path.
 */
const DEFAULT_REVISION_DOCUMENT_MAX_BYTES = 8 * 1024 * 1024;

/**
 * "Nothing changed" told apart from a genuine failure.
 *
 * By name rather than with `instanceof`: the class lives in `repository.ts`, which
 * nothing above `backend.ts` may reach at module scope, and re-loading the backend
 * inside a catch block to get at the constructor could replace the error being handled
 * with a load failure.
 */
function isNothingToCommit(error: unknown): boolean {
    return error instanceof Error && error.name === "NothingToCommitError";
}

/**
 * The backend saying it holds no session for the server a call was aimed at.
 *
 * Told apart from every other failure because it is the one this end can do something
 * about: Studio kept the token, so the answer is to present it again. A server that
 * refused the account, a branch that has diverged, a machine that is off - none of those
 * are helped by signing in, and all of them have to pass straight through.
 *
 * Matched on the sentence because that is all there is: the backend reports it as a plain
 * `Error` from Lore, with no code and no class of its own. Both spellings appear - one
 * from resolving the repository, one from the call that follows it - and the phrase is
 * stable in each. A future spelling that is missed here reads as it does today rather
 * than as anything worse.
 */
function isMissingBackendSession(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return /no token stored|no stored token|not signed in/i.test(message);
}

/**
 * The backend refusing a push because both sides have moved on.
 *
 * Matched on the sentence for {@link isMissingBackendSession}'s reason - it arrives as a plain
 * `LoreCallError` with no code of its own - and the phrase is the backend's own and measured
 * (`Branch has diverged, sync to merge remote changes`). A future wording that this misses reads as
 * it did before this existed, which is the raw sentence, rather than as anything worse.
 */
function isDivergedBranch(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return /diverged/i.test(message);
}

/**
 * A project path this layer cannot work in, said so before anything acts on it.
 *
 * Named rather than anonymous for the reason {@link isNothingToCommit} explains: callers
 * tell errors apart by name across a boundary where `instanceof` is not reliable.
 */
export class VcsProjectPathError extends Error {
    readonly code = VcsErrorCode.ProjectPath;

    constructor(readonly projectPath: string) {
        super(
            `Version control needs an absolute project path with no control characters, got `
            + `${JSON.stringify(projectPath)}. One that arrives relative, or with a newline or a `
            + `tab in it, has usually been through a layer that read its backslashes as escapes: `
            + `"D:\\Temp\\nls\\back" comes out of that as "D:Temp", a newline, "ls", a backspace, `
            + `"ack".`,
        );
        this.name = "VcsProjectPathError";
    }
}

/**
 * A sync asked for on a tree that still has changes nobody has recorded.
 *
 * Named rather than anonymous for the reason {@link isNothingToCommit} explains: this one reaches an
 * author, so the renderer has to be able to say it in their language rather than showing this
 * sentence.
 */
export class VcsUncommittedChangesError extends Error {
    readonly code = VcsErrorCode.UncommittedChanges;

    constructor() {
        super("Submit a version before syncing: this project has changes that are not recorded yet");
        this.name = "VcsUncommittedChangesError";
    }
}

/**
 * A push refused because this branch and the server's have both moved on.
 *
 * Named rather than passed through for the reason {@link VcsUncommittedChangesError} is named: it
 * reaches an author, and what reached them was the backend's English with the internal verb that
 * failed in front of it. The remedy has not changed and neither has the situation - only who says it.
 */
export class VcsBranchDivergedError extends Error {
    readonly code = VcsErrorCode.BranchDiverged;

    constructor(readonly detail: string) {
        super(detail);
        this.name = "VcsBranchDivergedError";
    }
}

/**
 * Refused because the app is on its way out, rather than started and abandoned.
 *
 * Not a nicety. Every Lore call is a koffi `async` call, and koffi delivers its result by
 * calling back into JS from a worker thread. A call still in flight when Node tears the main
 * process's environment down has that callback land on an environment that can no longer take
 * one, and koffi's answer to that is `napi_fatal_error` - `abort()`, SIGABRT, and the macOS
 * "NarraLeaf Studio quit unexpectedly" report on top of what the author thought was a clean
 * quit. So once {@link VcsManager.dispose} has drained the last call, nothing may start another.
 *
 * Named rather than anonymous for the reason {@link isNothingToCommit} explains.
 */
export class VcsShuttingDownError extends Error {
    readonly code = VcsErrorCode.ShuttingDown;

    constructor() {
        super("Version control is closing with the app; this call was refused rather than started");
        this.name = "VcsShuttingDownError";
    }
}

/**
 * Something else has this project's repository open, and the wait for it was given up.
 *
 * See {@link STORE_OPEN_TIMEOUT_MS} for what the wait costs and why it is bounded. Named rather
 * than anonymous so the interface can say the situation in the reader's language: the backend
 * produces no message at all for it, because from its point of view nothing failed.
 */
export class VcsRepositoryLockedError extends Error {
    readonly code = VcsErrorCode.RepositoryLocked;

    constructor(root: string) {
        super(`Another program is holding this project's version history: ${root}`);
        this.name = "VcsRepositoryLockedError";
    }
}

/**
 * Characters no path handed to this layer may contain.
 *
 * NUL everywhere: it terminates a C string, so a path carrying one means something different
 * on the far side of the FFI boundary than it does here. The rest of the C0 range on Windows
 * only, where such a name cannot exist at all - POSIX permits a newline in a filename and this
 * is not the place to decide otherwise.
 */
const FORBIDDEN_PATH_CHARACTERS = process.platform === "win32" ? /[\u0000-\u001f]/ : /\u0000/;

/**
 * The one spelling of a project path this manager works in: absolute, with this platform's
 * separators, and refused outright when it is neither.
 *
 * **Two spellings of one directory used to be two projects here**, and the consequence was not a
 * duplicated cache - it was a process deadlocking against itself. The session map and the operation
 * queue were keyed on the caller's string with only trailing separators removed, so
 * `D:/projects/demo` and `D:\projects\demo` produced two entries; the second opened a SECOND store
 * on the same repository, and Lore's repository lock is exclusive and BLOCKING (§4.12). The second
 * open never returns, nothing reports an error, the process sits at zero CPU, and every later call
 * on that project queues behind it forever. Measured in a running Studio: the panel stayed on
 * "Submitting this version" while an unqueued call answered in 0ms.
 *
 * The two spellings are not hypothetical. Window-close paths take the path from the window's props
 * while the renderer sends the one out of the project config, and nothing has ever required those
 * to agree on a separator. `path.resolve` unifies them, and makes the path absolute, which the
 * backend requires anyway (§4.4 - relative paths resolve against the process working directory,
 * which is never the project).
 *
 * **Which is exactly why a path that is not already absolute has to be refused rather than
 * resolved.** `path.resolve` does not report that it had to invent a root; it silently answers
 * with one built from the Electron main process's working directory. A caller that hands over
 * `D:Temp\demo` - the shape a `D:\Temp\demo` takes after one round of backslash-escape processing
 * somewhere upstream - would have a repository created under Studio's own install directory and be
 * told it succeeded, with a `root` in the reply nobody asked for. Refusing costs nothing (every
 * real project path in Studio originates in the main process, from a native dialog or a config
 * file) and turns a silent relocation into a sentence naming the likely cause.
 *
 * Case is folded by {@link projectKey} on Windows only, where the filesystem is case-insensitive
 * and `D:\Demo` and `D:\demo` are one directory holding one lock.
 */
function projectRoot(projectPath: string): string {
    if (
        typeof projectPath !== "string"
        || !path.isAbsolute(projectPath)
        || FORBIDDEN_PATH_CHARACTERS.test(projectPath)
    ) {
        throw new VcsProjectPathError(String(projectPath));
    }
    return path.resolve(projectPath);
}

/** The key the session map and the operation queue use. See {@link projectRoot}. */
function projectKey(projectPath: string): string {
    const resolved = projectRoot(projectPath);
    return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

/**
 * How long a store may take to open before the log says something.
 *
 * Below {@link STORE_OPEN_TIMEOUT_MS}, so this only ever fires for an open that is slow rather than
 * blocked - a cold disk, a large repository - and the blocked case is reported by the deadline
 * instead of by a warning nobody would connect to it.
 */
const SLOW_STORE_OPEN_MS = 1_000;

/**
 * How long an open may wait for the repository lock before it is refused.
 *
 * The lock is exclusive and BLOCKING (§4.12): an open against a repository something else holds
 * does not fail, it never returns - and because every call is a koffi `async` call on the libuv
 * thread pool, four of them stop the main process from reading ANY file, `fs` being on that same
 * pool. That is how "another Studio has this project" used to present: a workspace stuck on
 * "Opening project…", a window that could not be closed, and nothing anywhere saying why.
 *
 * So the wait is bounded and the refusal is Studio's. Short, because it is not a queue worth
 * standing in: version control is optional, every caller on the open path already treats a failure
 * as "this project has no repository today", and a project whose history is held by something else
 * is one to open and edit rather than one to sit in front of.
 */
const STORE_OPEN_TIMEOUT_MS = 2_000;

/**
 * How many revision comparisons one session keeps.
 *
 * Not a measurement, a bound: a comparison is orders of magnitude larger than the revision
 * metadata cached beside it, and stepping through a hundred versions must not turn into a hundred
 * change lists held for the life of the window. Twenty-four covers going back and forth across a
 * page of history, which is the pattern the cache exists for.
 */
const MAX_CACHED_REVISION_DIFFS = 24;

/** How long after start the first renewal pass runs. */
const RENEW_FIRST_DELAY_MS = 15_000;
/** How often renewal looks again. */
const RENEW_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** A browser sign-in is renewed once its token has less than this left. */
const RENEW_BEFORE_MS = 7 * 24 * 60 * 60 * 1000;
/**
 * How close to its end a sign-in is taken as ended by a call about to use it. A call takes time
 * to arrive, and a token with seconds left is refused by the time it does.
 */
const LAPSED_WITHIN_MS = 60 * 1000;

/**
 * What makes a sign-in the same one: the server, the address it was made at, and the account.
 *
 * A newline cannot occur in any of the three - two are URLs and the third is an identifier a server
 * issued - so one sign-in cannot be spelled to read as another.
 */
function signInKey(session: VcsServerSession): string {
    return `${session.remoteOrigin}\n${session.authUrl}\n${session.account.userId}`;
}

/** How long a refresh token waits for `addServer` before it is dropped. */
const PENDING_REFRESH_MS = 10 * 60 * 1000;

/**
 * A session with what the server said about itself written onto it.
 *
 * The three fields are the server's own account of itself and nothing the session depends
 * on, so a session that has none is left as it is rather than filled with blanks: the
 * difference between "this server calls itself nothing" and "nobody has asked it yet" is
 * the difference between a name to show and an address to fall back to.
 */
function describeServerSession(
    session: VcsServerSession,
    description: VcsServerDescription | undefined,
): VcsServerSession {
    if (!description) return session;
    return {
        ...session,
        name: description.name,
        version: description.version,
        capabilities: [...description.capabilities],
        policy: { ...description.policy },
    };
}

export class VcsManager extends Manager {
    private readonly sessions = new Map<string, VcsSession>();
    /** Serializes work per project so two callers cannot interleave on one store. */
    private readonly operations = new Map<string, Promise<unknown>>();
    /**
     * Opens in flight, so concurrent first callers share one store rather than each opening their
     * own. See {@link sessionFor} for what the second store costs.
     */
    private readonly opening = new Map<string, Promise<VcsSession>>();
    /**
     * Latched by {@link dispose} and never cleared: it is set on the way out of the process, and
     * the only thing that could clear it is the app not quitting after all, which does not happen
     * once the quit has got as far as draining. See {@link VcsShuttingDownError} for what starting
     * a call after the drain costs.
     */
    private shuttingDown = false;
    /**
     * Sign-in questions on screen, keyed by server and project, so that two requests arriving
     * while one is open wait for the same answer rather than raising a second window over the first.
     */
    private readonly sessionQuestions = new Map<string, Promise<boolean | null>>();

    /**
     * How this manager reaches a server over its session, for the two questions publishing
     * asks there - what a server already holds, and recording a new project on it.
     *
     * Handed in the way {@link flushPendingSaves} is, and for the same reason: this manager
     * holds a `BaseApp` and the sessions live on the {@link TeamManager}, which is built
     * after this one. A thunk closes over that manager and reads it when a publish runs,
     * long after both exist. Absent only in a test that does not publish; the product always
     * wires it.
     *
     * `askSessionUse` is the sign-in question, handed in for the same reason. Absent, nothing
     * is ever asked and a project uses only what it was already granted - the safe reading for a
     * test, and for anything that runs with no window to ask in.
     *
     * `onServerToken` is told whenever a server's token is replaced - a new sign-in, or a renewal -
     * so that a session already open with the old one can present the new one. Without it, a Team
     * session the server refused for an expired token went on presenting that token until Studio
     * restarted, and a renewal that had already succeeded changed nothing on screen.
     */
    constructor(
        app: BaseApp,
        private readonly flushPendingSaves?: PendingSaveFlush,
        private readonly teamSessionCall?: TeamSessionCall,
        private readonly askSessionUse?: ServerSessionAsker,
        private readonly onServerToken?: (remoteOrigin: string) => void,
    ) {
        super(app);
    }

    public async initialize(): Promise<void> {
        // Before anything can reach the library: it reads where its token store is on every
        // call, and on macOS the answer is a directory of Studio's own. See `loreAuthStore.ts`.
        configureLoreAuthStore(this.app.getUserDataDir());

        // Nothing eager. Probing availability would load a 29MB native library on
        // every launch for a feature many projects never touch, and opening a
        // store takes Lore's exclusive repository lock. Both wait for first use.
        //
        // The one thing started here is renewing browser sign-ins, which reads two
        // sealed values and asks a server only when a token is near its end.
        const renew = (): void => {
            void this.renewServerTokens().catch((error: unknown) => {
                this.app.logger.warn("[Vcs] Renewing sign-ins failed:", error instanceof Error ? error.message : String(error));
            });
        };
        this.renewal = setTimeout(renew, RENEW_FIRST_DELAY_MS);
        this.renewal.unref?.();
        this.renewalTimer = setInterval(renew, RENEW_INTERVAL_MS);
        this.renewalTimer.unref?.();
    }

    /**
     * Whether a server's data port accepts a connection; see {@link tellRefusalApart}. A field so a
     * test can answer it without opening a socket.
     */
    protected dataPortAnswers: (remoteOrigin: string) => Promise<boolean> = portAnswers;

    /** The first renewal pass, a little after start so it never competes with the launch. */
    private renewal: NodeJS.Timeout | undefined;
    /** The renewal passes after it. */
    private renewalTimer: NodeJS.Timeout | undefined;

    /**
     * Refresh tokens from browser sign-ins, held between the browser handing a token back
     * and `addServer` learning which server it is for. Keyed by the token, which is the one
     * thing both calls have; dropped after a few minutes either way.
     */
    private readonly pendingRefresh = new Map<string, { refreshToken: string; at: number }>();

    /**
     * The authorities waiting for an author's answer, as this process knows them: which probe found
     * each, for which window, and which trust window was opened for it. An install goes by this
     * record and by nothing a window says - see `authorityTrustRequests.ts`.
     */
    private readonly authorityTrustRequests = new AuthorityTrustRequests();

    /** Whether this host can run version control at all, and why not if it cannot. */
    public async getAvailability(): Promise<VcsAvailability> {
        return getVcsAvailability();
    }

    /**
     * The backend every call in this class starts from, refused once the app is quitting.
     *
     * One check covers the whole surface precisely because reaching the backend is the only way
     * to reach Lore: there is no verb that does not come through here first. {@link releaseSession}
     * is the one deliberate exception - it calls `requireVcsBackend` directly - because closing a
     * store is the work the latch exists to protect, not work it should refuse.
     */
    private async requireBackend(): Promise<VcsBackend> {
        if (this.shuttingDown) {
            throw new VcsShuttingDownError();
        }
        return requireVcsBackend();
    }

    /**
     * Run `task` with exclusive access to one project's Lore session.
     * Mirrors the operations-map pattern the other per-project managers use.
     */
    private async serialize<T>(projectPath: string, task: () => Promise<T>): Promise<T> {
        const key = projectKey(projectPath);
        const previous = this.operations.get(key) ?? Promise.resolve();
        const tracked = previous.catch(() => undefined).then(task);
        // Keep the chain alive on failure; an error must not wedge the project.
        const guarded = tracked.catch(() => undefined);
        this.operations.set(key, guarded);
        void guarded.finally(() => {
            if (this.operations.get(key) === guarded) {
                this.operations.delete(key);
            }
        });
        return tracked;
    }

    /**
     * Open a store, announcing a slow open and refusing a blocked one.
     *
     * The open itself cannot be cancelled - it is an FFI call on a worker thread, and nothing this
     * side of it can take that thread back - so what the deadline ends is *waiting* on it, not the
     * call. The abandoned call is still adopted: if the other process eventually lets go and the
     * open finally succeeds, the handle that arrives is closed and the repository released, because
     * a store nobody holds a reference to is a lock this process would keep for the rest of its
     * life. That is the leak `sessionFor`'s own comment describes, arriving by a different route.
     *
     * See {@link STORE_OPEN_TIMEOUT_MS} for the bound and why it is short.
     */
    private async openStoreAnnouncingDelay(
        backend: VcsBackend,
        globals: LoreGlobals,
        root: string,
    ): Promise<StoreHandle> {
        const slow = setTimeout(() => {
            this.app.logger.warn(
                "[Vcs] Still waiting to open", root,
                "- another process is holding this repository.",
            );
        }, SLOW_STORE_OPEN_MS);

        let abandoned = false;
        const pending = backend.openStore(globals, root);
        // Attached before the race, so a handle that arrives after the deadline has somewhere to be
        // given back rather than being dropped on the floor.
        void pending.then(
            (store) => {
                if (!abandoned) return;
                this.app.logger.info("[Vcs] Releasing the store for", root, "- nothing waits for it any more.");
                void backend.closeStore(globals, store).catch(() => undefined);
                void backend.releaseRepository(globals).catch(() => undefined);
            },
            () => undefined,
        );

        const deadline = new Promise<never>((_, reject) => {
            // The flag is set in the timer rather than in a catch further out, so an open that
            // lands in the same turn as the deadline cannot slip through between the two and leave
            // its handle unreleased.
            setTimeout(() => {
                abandoned = true;
                reject(new VcsRepositoryLockedError(root));
            }, STORE_OPEN_TIMEOUT_MS).unref?.();
        });

        try {
            return await Promise.race([pending, deadline]);
        } finally {
            clearTimeout(slow);
        }
    }

    /**
     * The globals every call in this class runs on.
     *
     * **`offline` is the single most consequential flag here, and it defaults to on.**
     * Offline, the backend never opens a socket, so a status read from the status bar
     * cannot wait on a network no matter what a project's config says. Online, the same
     * read takes 2.03 s against a server that does not answer (measured) - affordable for
     * something the author pressed, and not for anything that happens on opening a
     * project.
     *
     * `offline: false` is therefore reachable from exactly six places, all of them in this
     * class and all of them named after an act the author performed: reading the sync
     * state, pushing, syncing, cloning, signing in, and putting this tree on the version a
     * live session is running from - which is somebody having pressed Join. Adding a
     * seventh means deciding, again, that a socket may be opened without anyone asking for
     * it. The sixth reads only; see {@link restoreRevision}.
     */
    private globalsFor(root: string, options: { online?: boolean } = {}): LoreGlobals {
        return {
            repositoryPath: root,
            offline: !options.online,
            // Retain fragments fetched from a remote. Off upstream by default, which
            // would make repeated diffs of the same two revisions re-fetch every time.
            cache: true,
            storeKeepAlive: true,
            /**
             * One second, not the ten-second default, and this number is the difference
             * between a commit that feels instant and one that appears to hang.
             *
             * MEASURED: `repositoryFlush` waits out the remaining keep-alive window of the
             * last call that kept the store alive. On the default the commit pipeline took
             * 10,012 ms of which the flush was 9,996; with this set to 1 it is 1,009 ms of
             * which the flush is 988; with keep-alive off entirely it is 29 ms. Staging and
             * committing themselves are 5-20 ms in every configuration, so the entire cost
             * is the wait.
             *
             * Also measured, because it is the obvious wrong fix: passing
             * `storeKeepAlive: false` on the pipeline's own calls changes NOTHING (1,029 ms
             * with it, 1,009 without). The wait belongs to the reads that came before, so
             * only the window length can shorten it.
             *
             * Kept rather than removed because reopening the store per call is what it
             * avoids for a burst of blob reads when a diff view opens, and one second is
             * far longer than the gap inside such a burst. If a future measurement shows
             * reopening is free, this whole flag can go and commits get the other second
             * back.
             */
            storeKeepAliveSeconds: 1,
        };
    }

    /**
     * The session for one project, opening it the first time it is asked for.
     *
     * **At most one open per project is ever in flight, and that is load-bearing.** Recording the
     * session takes two awaits - the store, then the identity read - and a second caller arriving
     * inside that window used to miss the map and open a store of its own. Only the last one
     * reached `sessions.set`; the earlier handles were unreachable, so `closeProject` could not
     * release them and Lore held the repository - exclusively - for the rest of the process's life.
     * Measured in a running Studio: opening a versioned project logged four "Opened session" lines
     * and closing it logged one.
     *
     * What that costs is not a stale cache. Reopening the same project then blocks on the lock
     * Lore never gave back (it blocks rather than failing, §4.12), and because every Lore call is a
     * koffi `async` call it blocks on a **libuv thread pool** thread. Four of them is the whole
     * default pool, and `fs` runs on that same pool - so the second open of a project stopped the
     * main process reading ANY file: no assets, no stories, no dashboard, and a window that could
     * not be closed because the close path waits for a checkpoint.
     *
     * So callers that arrive during an open join it instead of starting another.
     */
    private async sessionFor(projectPath: string): Promise<{ session: VcsSession; backend: VcsBackend }> {
        const backend = await this.requireBackend();
        const key = projectKey(projectPath);
        const existing = this.sessions.get(key);
        if (existing) return { session: existing, backend };

        const opening = this.opening.get(key) ?? this.openSession(projectPath, key, backend);
        return { session: await opening, backend };
    }

    /**
     * Open one store and record it, exactly once per project.
     *
     * Registered in {@link opening} before it can yield - the body runs synchronously up to its
     * first await, and nothing else can interleave in between - so a caller arriving a tick later
     * finds the promise rather than an empty map.
     */
    private openSession(projectPath: string, key: string, backend: VcsBackend): Promise<VcsSession> {
        const pending = (async (): Promise<VcsSession> => {
            // The normalized path rather than the key: the key is case-folded for lookup and this
            // is what is handed to the backend and used to build absolute paths off.
            const root = projectRoot(projectPath);
            const globals = this.globalsFor(root);
            const store = await this.openStoreAnnouncingDelay(backend, globals, root);

            let repositoryId: LoreHex;
            try {
                // The repository id comes off the revision-history header, a purely
                // local read. Deliberately not `repositoryInfo`: that verb dials the
                // remote even under `offline: true` and blocks until the socket times out.
                const identity = await backend.readRepositoryIdentity(globals);
                if (!identity?.repository) {
                    throw new Error(
                        "Repository has no revisions yet; version control is unavailable until the first commit",
                    );
                }
                repositoryId = identity.repository;
            } catch (error) {
                // Do not leak the handle (or the exclusive lock) if identity lookup fails.
                // Closing the store is not enough on its own: Lore keeps the repository
                // itself open afterwards, and while it does, the directory cannot be
                // deleted and the author's `lore` CLI blocks on the lock instead of
                // failing. This path runs on every `isRepository` check against a
                // directory that turns out not to be one, so it is not a rare corner.
                await backend.closeStore(globals, store).catch(() => undefined);
                await backend.releaseRepository(globals).catch(() => undefined);
                throw error;
            }

            // Local read of the repository's own config; no socket. Failure is not fatal to
            // opening: a project whose server cannot be read is one that authors revisions from
            // the settings, which is exactly what an offline project does anyway.
            const remote = await backend.readRemote(globals).catch(() => null);

            const session: VcsSession = {
                root,
                store,
                repositoryId,
                globals,
                remoteOrigin: remote ? parseVcsRemoteUrl(remote)?.origin ?? remote : null,
                details: new Map(),
                diffs: new Map(),
            };
            this.sessions.set(key, session);
            this.app.logger.info("[Vcs] Opened session", root, repositoryId);
            return session;
        })();

        this.opening.set(key, pending);
        void pending.catch(() => undefined).finally(() => {
            // A failed open must not become the cached answer: the next caller has to try again
            // (a directory that is not a repository is asked about on every `isRepository`).
            if (this.opening.get(key) === pending) this.opening.delete(key);
        });
        return pending;
    }

    /**
     * True when this host has a working backend AND the directory is a Lore
     * repository. Returns false rather than throwing on an unsupported host, so
     * a caller can use it as a plain feature check.
     *
     * Queued like every other verb, and not because it touches the store: it is the ONE question
     * three separate surfaces ask the moment a workspace opens (the rail, the switcher menu and the
     * status-bar cell each read the head for themselves, by design), so an unqueued one ran
     * alongside whatever else those surfaces started - which is how the open race in
     * {@link sessionFor} became the normal case rather than a corner. The queue is also what makes
     * {@link closeProject} able to see a session this call is about to record.
     */
    public async isRepository(projectPath: string): Promise<boolean> {
        try {
            await this.serialize(projectPath, () => this.sessionFor(projectPath));
            return true;
        } catch {
            return false;
        }
    }

    /**
     * Put a project under version control, recording its first version. Fails if the
     * directory already holds a repository that has one.
     *
     * Never called on Studio's behalf. Creating a repository writes `.lore/` into the
     * author's project and takes an exclusive lock on it, so it is theirs to decide.
     *
     * Ordering matters and runs against the grain of the rest of this class: every
     * other entry point starts from {@link sessionFor}, which cannot exist yet - it
     * reads the repository id off the revision history, and there is no history until
     * this method makes one. So init works on bare globals and takes no session. That
     * is also true of a repository this finds rather than creates: a clone with no
     * revisions in it has no session either, which is why the release below has to run
     * for that case as much as for a fresh one.
     */
    public async initRepository(
        projectPath: string,
        options: InitRepositoryOptions = {},
    ): Promise<VcsRepositoryInfo> {
        return this.serialize(projectPath, async () => {
            const backend = await this.requireBackend();
            const root = projectRoot(projectPath);
            const globals = this.globalsFor(root);
            /**
             * Whether this call is the only thing holding the repository.
             *
             * Cleared for one refusal and one only: a directory that was already a
             * repository WITH revisions can have a LIVE SESSION on it - `isRepository`
             * opens one on every project the workspace shows - and releasing the
             * repository out from under that would leave an open store handle pointing
             * at nothing. Every other way out of this block, including the empty
             * repository that gets adopted and committed into, is a repository nothing
             * else can have opened.
             */
            let held = true;
            try {
                // Through the same resolver as every other write: the first commit's
                // author must not be the one revision in the repository attributed
                // differently from the rest.
                const created = await backend.initRepository(globals, {
                    ...options,
                    identity: this.resolveIdentity(options.identity),
                });
                this.app.logger.info("[Vcs] Initialised repository", root, created.repositoryId);
                return {
                    root,
                    repositoryId: created.repositoryId,
                    head: created.revision,
                    // Exactly the commit just made; nothing else can have happened yet.
                    headNumber: 1,
                    // Asked rather than assumed - the default branch is the backend's decision, not
                    // ours - but NOT allowed to fail the enable. The repository at this point is
                    // created, committed and flushed; refusing to report success because a cosmetic
                    // read came back empty would send the author to try again and be told they are
                    // already versioned. "" is the same "not reported" every other producer of this
                    // field uses, and the renderer re-reads the identity through `getInfo` the
                    // moment this resolves anyway.
                    branch: await backend.readBranchIdentity(globals)
                        .then((identity) => identity.branch)
                        .catch(() => ""),
                };
            } catch (error) {
                if (error instanceof backend.RepositoryExistsError) held = false;
                throw error;
            } finally {
                // No session was opened here, so nothing else in this class will ever
                // let go of the repository - and Lore holds it open after the last
                // call. Left held, the project directory cannot be moved or deleted
                // and the author's own `lore` CLI blocks on the lock without an error.
                // In the `finally` because a half-created repository holds it too.
                if (held) {
                    await backend.releaseRepository(globals).catch((error) => {
                        this.app.logger.warn("[Vcs] Failed to release the repository after init", root, error);
                    });
                }
            }
        });
    }

    /**
     * Who to record as the author.
     *
     * Lore's `identity` is a per-call global rather than repository configuration, so
     * every write has to answer this. Three sources, in order, and the first is the
     * seam a logged-in identity plugs into without touching anything else here.
     *
     * An `explicit` identity is taken WHOLE - no email is folded into it - because a
     * caller that passes one is passing a finished identity, not a name to decorate.
     * The two settings are composed by {@link composeVcsIdentity}, which owns the
     * `Name <email>` shape and the four ways those two fields can be empty.
     *
     * `signedIn` is the sign-in the project uses ({@link projectServerSession}), never simply
     * the one held for its server: a project that does not use a sign-in records the author's
     * own name, which is what the panel beside the commit box says it will.
     */
    private resolveIdentity(explicit?: string, signedIn?: VcsServerSession | null): string {
        const state = this.app.getGlobalState();
        const configuredName = state.get("versionControl.authorName");
        const configuredEmail = state.get("versionControl.authorEmail");
        return explicit?.trim()
            || signedIn?.account.identity
            || composeVcsIdentity(
                typeof configuredName === "string" ? configuredName : "",
                typeof configuredEmail === "string" ? configuredEmail : "",
            )
            || UNCONFIGURED_IDENTITY;
    }

    /**
     * The identity a call that reaches the network has to carry.
     *
     * **Not the author's name, and the difference is the whole of it.** The backend keeps a
     * signed-in session in a per-user store and looks it up by the account id the server issued,
     * so an online call carrying `Ada Blackwood <ada@example.com>` where the store holds a
     * session under a random identifier fails with `No token stored` - which reads as a token
     * nobody ever presented, and is one presented under a different key.
     *
     * **This is also the whole of what keeps one project's calls apart from another's.** The
     * backend presents the stored session for any call that carries the account id, whichever
     * repository it is for, so the account id goes only on calls from a project the author said
     * uses it - `signedIn` is that answer, and nothing a caller passes can stand in for it. A
     * renderer-supplied identity never reaches an online call for the same reason.
     *
     * A project with no sign-in falls back to the author's identity, because a bare server has no
     * session to look up and records whatever it is told. That fallback is what keeps Studio
     * working against a `loreserver` with nothing in front of it.
     */
    private onlineIdentity(signedIn: VcsServerSession | null): string {
        return signedIn?.account.userId ?? this.resolveIdentity();
    }

    /**
     * Run one call that reaches a server, presenting the stored token again if the backend
     * turns out not to have one.
     *
     * **The two stores can hold different things, and only one of them is Studio's.** A
     * session recorded here says an author signed in; the token the backend presents is in
     * a store belonging to the machine, outside this profile and outside every repository.
     * Anything that empties that store while this one is intact - a reinstall, settings
     * carried to another machine, another tool clearing it - leaves Studio listing a server
     * it can read over its API and refusing every clone, push and sync against it with a
     * backend sentence about a token nobody here was ever asked for.
     *
     * Studio holds the token, sealed, so that is a state it can leave on its own: present
     * it again and run the call a second time. Once, and only for the failure that says the
     * backend has no session - a refusal from the server itself is an answer, and repeating
     * it would be a second refusal a moment later.
     *
     * `signedIn` is the sign-in the calling project uses, and null where it uses none: a project
     * the author has not said uses a sign-in does not get the token presented on its behalf.
     *
     * `remoteOrigin` is the server the call went to, and it is only for naming the failure: where
     * that server asked for a sign-in, this installation holds one for it, and the project does not
     * use it, the refusal is said as exactly that ({@link VcsSignInUnusedError}) rather than as the
     * backend's sentence about a token, which reads as though nobody had ever signed in.
     */
    private async withServerSession<T>(
        signedIn: VcsServerSession | null,
        run: () => Promise<T>,
        remoteOrigin: string | null = null,
    ): Promise<T> {
        await this.renewLapsedSignIn(signedIn);
        try {
            return await run();
        } catch (error) {
            if (!isMissingBackendSession(error)) throw error;
            if (signedIn === null) {
                if (remoteOrigin !== null && this.storedServerSession(remoteOrigin) !== null) {
                    throw new VcsSignInUnusedError(error instanceof Error ? error.message : String(error));
                }
                throw error;
            }
            if (!(await this.presentStoredToken(signedIn))) throw error;
            return run();
        }
    }

    /**
     * Hand the backend the token this installation kept for one server.
     *
     * The same call {@link addServer} makes, with the same token, which is why it needs
     * nothing from the author. False for every way it cannot happen - no session, no token
     * this process can unseal, no Lore build, a server that refused it - and the caller
     * then reports the failure it already had rather than one from here.
     *
     * The session is read again rather than taken as given: a sign-in replaced by another account
     * since the caller looked is not the one the caller was allowed to present.
     */
    private async presentStoredToken(signedIn: VcsServerSession): Promise<boolean> {
        const remoteOrigin = signedIn.remoteOrigin;
        const session = this.storedServerSession(remoteOrigin);
        if (session === null || session.account.userId !== signedIn.account.userId) return false;
        const token = this.keptToken(session);
        if (token === null) return false;
        const backend = await requireVcsBackend().catch(() => null);
        if (backend === null) return false;

        try {
            await backend.signInToServer(
                { repositoryPath: "", offline: false, cache: false },
                {
                    remoteUrl: remoteOrigin,
                    authUrl: session.authUrl,
                    token,
                    userDataDir: this.app.getUserDataDir(),
                },
            );
            this.app.logger.info("[Vcs] Presented the stored token to", remoteOrigin, "again");
            return true;
        } catch (error) {
            this.app.logger.warn(
                "[Vcs] The stored token for", remoteOrigin, "was not accepted:",
                error instanceof Error ? error.message : String(error),
            );
            return false;
        }
    }

    // -- which project uses which sign-in --------------------------------------------------

    /** The answers given so far, one row per (server, project). See `serverSessionScope.ts`. */
    private sessionUses(): VcsSessionUse[] {
        return readSessionUses(this.app.getGlobalState().get(SESSION_USES_KEY));
    }

    /** Where one project stands with the sign-in held for one server. */
    private sessionStandingOf(projectPath: string, remoteOrigin: string | null | undefined): SessionStanding {
        return sessionStanding({
            sessions: this.storedServerSessions(),
            uses: this.sessionUses(),
            remoteOrigin,
            projectPath,
        });
    }

    /**
     * The sign-in one project uses at one server, or null.
     *
     * A read: it never asks. Used wherever the answer decides something without the author having
     * pressed anything - whose name a version records, what a panel draws - and by the requests
     * that did ask, once {@link settleSessionUse} has recorded the answer.
     */
    private projectServerSession(
        projectPath: string,
        remoteOrigin: string | null | undefined,
    ): VcsServerSession | null {
        const standing = this.sessionStandingOf(projectPath, remoteOrigin);
        return standing.kind === "granted" ? standing.session : null;
    }

    /** Write one pair's answer. `userId` null is a no. */
    private recordSessionUse(projectPath: string, remoteOrigin: string, userId: string | null): void {
        this.app.getGlobalState().set(SESSION_USES_KEY, withSessionUse(this.sessionUses(), {
            remoteOrigin,
            projectPath,
            userId,
            at: Date.now(),
        }));
        this.app.logger.info(
            "[Vcs]",
            userId === null ? "A project does not use the sign-in for" : "A project uses the sign-in for",
            remoteOrigin, "-", path.basename(projectPath),
        );
    }

    /**
     * The sign-in one project uses at one server, having asked the author first where this request
     * is one that may ask.
     *
     * Asked outside every per-project queue, and that is deliberate: the question waits on a
     * person, and a queue held for as long as they think about it would stop every read the version
     * rail makes of this project in the meantime. Callers therefore settle this first and then do
     * their work, which reads the recorded answer with {@link projectServerSession}.
     *
     * The answer is recorded for the account that was shown. If the sign-in at that address was
     * replaced while the window was open, nothing is recorded: the author agreed to an account that
     * is no longer the one a request would carry.
     */
    private async settleSessionUse(
        projectPath: string,
        remoteOrigin: string | null,
        mode: SessionAskMode,
    ): Promise<VcsServerSession | null> {
        const standing = this.sessionStandingOf(projectPath, remoteOrigin);
        if (standing.kind === "granted") return standing.session;
        if (standing.kind === "none" || remoteOrigin === null) return null;
        const ask = this.askSessionUse;
        if (!shouldAskForSessionUse(standing, mode) || ask === undefined) return null;

        // A newline cannot occur in an origin, so this cannot be made to collide by naming a
        // directory cleverly.
        const key = `${remoteOrigin}\n${sessionUseProjectKey(projectPath)}`;
        let question = this.sessionQuestions.get(key);
        if (question === undefined) {
            const asking: Promise<boolean | null> = ask({ projectPath: projectRoot(projectPath), session: standing.session })
                .catch((error: unknown) => {
                    this.app.logger.warn("[Vcs] Could not ask about a sign-in:", error);
                    return null;
                })
                .finally(() => {
                    if (this.sessionQuestions.get(key) === asking) this.sessionQuestions.delete(key);
                });
            this.sessionQuestions.set(key, asking);
            question = asking;
        }
        const answer = await question;
        if (answer === null) return null;

        const now = this.storedServerSession(remoteOrigin);
        if (now === null || now.account.userId !== standing.session.account.userId) return null;
        this.recordSessionUse(projectPath, remoteOrigin, answer ? now.account.userId : null);
        return answer ? now : null;
    }

    /**
     * Refuse a request about a server from a project that is not trusted.
     *
     * The server such a request reaches is the one named in the project's own `.lore/config.toml`,
     * which makes it an address the project chose - the kind of thing `DISTRUSTED_OPERATIONS` is
     * for. Asked of the path this manager is given, so it is only as good as the handler's check
     * that the path is the calling window's own project (`requireWindowProject`).
     */
    private refuseDistrustedServerUse(projectPath: string): void {
        const refused = projectDistrustedRefusal(this.app, projectPath, "server connection");
        if (refused) {
            this.app.logger.warn("[Vcs]", refused, "-", path.basename(projectPath));
            throw new VcsProjectDistrustedError(refused);
        }
    }

    /** The server a project names, read under its queue: a local read of the repository's config. */
    private async remoteOriginOf(projectPath: string): Promise<string | null> {
        return this.serialize(projectPath, async () => (await this.sessionFor(projectPath)).session.remoteOrigin);
    }

    /** The session recorded for this server, if this installation has signed in to it. */
    private storedServerSession(remoteOrigin: string | null | undefined): VcsServerSession | null {
        if (!remoteOrigin) return null;
        const stored = this.app.getGlobalState().get("versionControl.serverSessions");
        const sessions = Array.isArray(stored) ? (stored as VcsServerSession[]) : [];
        return sessions.find((session) => session.remoteOrigin === remoteOrigin) ?? null;
    }

    private writeStoredServerSessions(sessions: VcsServerSession[]): void {
        this.app.getGlobalState().set("versionControl.serverSessions", sessions);
    }

    /**
     * Refuse a sign-in that would hand a server this installation already knows to another machine.
     *
     * A stored sign-in is filed under the server's data address and records where its tokens go.
     * Both halves of a new sign-in come from outside this process - a token's own claims, a
     * server's description of itself, a window's request - so a sign-in at one machine could name
     * another server's data address and replace that server's record: every project on it would
     * then present the author's account to, and take its sign-in from, the wrong machine. A
     * server that is already known is therefore signed in to where it was signed in to before.
     *
     * Moving a server to another machine is still possible, as two acts the author takes and can
     * see: remove the server, then add it again.
     *
     * Asked before anything is opened, because the record in the global state is not the only
     * one: the backend keeps its own, keyed the same way, and the sign-in itself writes it.
     */
    private refuseSignInElsewhere(backend: VcsBackend, remoteOrigin: string, authUrl: string): void {
        const known = this.storedServerSession(remoteOrigin);
        const knownHost = known ? hostOfDescribedAddress(known.authUrl) : null;
        // A record whose sign-in address is not an address has nothing to be compared with.
        if (known === null || knownHost === null) return;
        if (hostOfDescribedAddress(authUrl) === knownHost) return;
        this.app.logger.warn(
            "[Vcs] Refused a sign-in for", remoteOrigin, "at", authUrl,
            "- this installation signs in to that server at", known.authUrl,
        );
        throw new backend.VcsSignInError(
            { kind: "token" },
            `This installation signs in to ${remoteOrigin} at ${known.authUrl}, and this token is for`
            + ` ${authUrl}. Remove the server first to sign in to it somewhere else.`,
        );
    }

    /**
     * The token kept for a stored session, when it may be sent where that session points.
     *
     * Null for a token that names another address than the session's: the two records disagree,
     * and neither the token nor the refresh token beside it leaves this machine until the server
     * is added again. See `keptTokenIsFor`.
     */
    private keptToken(session: VcsServerSession): string | null {
        const token = recallServerToken(this.app.getGlobalState(), session.remoteOrigin);
        if (token === null) return null;
        if (keptTokenIsFor(token, session.authUrl)) return token;
        this.warnTokenAddress(session);
        return null;
    }

    private readonly warnedTokenAddress = new Set<string>();

    private warnTokenAddress(session: VcsServerSession): void {
        const key = `${session.remoteOrigin}\n${session.authUrl}`;
        if (this.warnedTokenAddress.has(key)) return;
        this.warnedTokenAddress.add(key);
        this.app.logger.warn(
            "[Vcs] The token kept for", session.remoteOrigin, "does not name", session.authUrl,
            "- it is not sent there. Add the server again to sign in.",
        );
    }

    /**
     * Record the working tree as a new revision.
     *
     * The pipeline, in the one order that does not lose data:
     *
     * ```
     * flush the renderer's pending saves -> stage -> label -> commit -> flush Lore
     * ```
     *
     * The label sits before the commit, not after, and that is measured rather than
     * stylistic - see `commitWorkingTree`.
     *
     * **The renderer flush comes first** and is the step that is easy to leave out.
     * Studio's auto-save is debounced, so at any instant there is usually an edit that
     * has been typed and not written. Staging before it lands produces a revision that
     * describes a document already superseded on disk - and the author has no way to
     * see that, because the file they are looking at is right and only the history is
     * wrong. It runs inside the per-project serialization so nothing can stage between
     * the flush and the commit.
     *
     * **Lore's flush comes last, and before success is reported.** Not politeness: see
     * `commitWorkingTree`.
     *
     * Throws {@link NothingToCommitError} when the tree has not changed, which for an
     * author who pressed Commit is the answer rather than an error - the message says
     * so in words they can read, instead of Lore's "Nothing staged for commit".
     */
    public async commit(projectPath: string, options: VcsCommitOptions = {}): Promise<VcsCommitResult> {
        return this.commitWithKind(projectPath, "commit", options.message?.trim() || DEFAULT_COMMIT_MESSAGE, options);
    }

    /**
     * Record a checkpoint: an ordinary revision that the author did not ask for.
     *
     * Answers null rather than throwing for the two cases an automatic operation must
     * treat as normal - the project is not under version control (or this host has no
     * backend), and nothing has changed since the last revision. An empty revision
     * every fifteen minutes would make the history unreadable and "restore to before
     * lunch" unanswerable, so "nothing changed, no revision" holds for the timer and for
     * all three unconditional checkpoints alike.
     *
     * Real failures still throw. A checkpoint that could not be written because the
     * disk is full is not the same as one that was not needed.
     */
    public async checkpoint(
        projectPath: string,
        reason: VcsCheckpointReason,
        options: VcsCommitOptions = {},
    ): Promise<VcsCommitResult | null> {
        // Cheaper than it looks - the session is opened once per project and reused by
        // everything else - and it is what keeps an unversioned project silent rather
        // than logging a failure every interval for the rest of the session.
        if (!(await this.isRepository(projectPath))) return null;

        const message = options.message?.trim() || CHECKPOINT_MESSAGES[reason];
        try {
            const result = await this.commitWithKind(projectPath, "checkpoint", message, options);
            this.app.logger.info("[Vcs] Checkpoint", reason, result.revision);
            return result;
        } catch (error) {
            if (isNothingToCommit(error)) return null;
            throw error;
        }
    }

    private async commitWithKind(
        projectPath: string,
        kind: VcsRevisionKind,
        message: string,
        options: VcsCommitOptions,
    ): Promise<VcsCommitResult> {
        return this.serialize(projectPath, async () => {
            // First, and inside the lock. See the ordering note on `commit`.
            if (this.flushPendingSaves) {
                await this.flushPendingSaves(projectPath).catch((error) => {
                    this.app.logger.warn("[Vcs] Could not flush pending saves before committing", error);
                });
            }

            const { session, backend } = await this.sessionFor(projectPath);
            return backend.commitWorkingTree(
                { ...session.globals, identity: this.resolveIdentity(options.identity, this.projectServerSession(session.root, session.remoteOrigin)) },
                { message, kind },
            );
        });
    }

    /**
     * Put the working tree back to what one revision held, and record that as a new revision.
     *
     * **Restoring adds to history; it never rewinds it.** Restoring to `#12` writes `#12`'s content
     * over the working tree and commits the result as `#62`. Nothing between them disappears. That is
     * the only model the backend can honestly offer - it has no verb that moves a branch tip
     * backwards - and it is also the only one where a restore the author regrets is itself
     * recoverable.
     *
     * The order below is the whole of it, and every step is where it is because moving it loses
     * something:
     *
     *  1. **Enumerate the revision.** A pure read, and the step that establishes the revision exists
     *     at all - on a project with a remote it is also where the network wait happens
     *     (docs/version-control.md §6). Before the checkpoint on purpose: a restore that turns out to
     *     be impossible must not have already left a revision in the author's history for it.
     *  2. **Enumerate the working set**, which decides what may be DELETED. Only paths `isVersioned`
     *     accepts are ever enumerated, so `.nlstudio/`, `editor/cache`, `dist` and `.lore/` are
     *     outside this operation in both directions.
     *  3. **Checkpoint.** The one place in the feature where a checkpoint is taken BEFORE the act,
     *     because this is the one act that overwrites files the author may never have recorded.
     *     A failure here ABORTS the restore - "note the error and carry on" would mean overwriting
     *     their work with nothing to get it back from. "Nothing to record" is not a failure: a clean
     *     tree's pre-restore state IS the head, so there is nothing a checkpoint could add.
     *  4. **Write, then delete.** Deletions last, so an interruption leaves a tree with too much in
     *     it rather than one with holes. See `revisionRestore.ts` for why nothing recurses.
     *  5. **Commit.** The one step whose failure is REPORTED rather than thrown
     *     ({@link VcsRestoreResult.recordFailure}), because it is the only one that fails with the
     *     author's files already changed: the restored tree is on disk and uncommitted, which is a
     *     state they can see and record themselves - and step 3's checkpoint is still the way back.
     *     Thrown, it would read to every caller as "nothing happened", and the renderer would keep
     *     showing documents that are no longer what is on disk. An unchanged tree answers
     *     `revision: null` with no failure: restoring to what is already on disk changed nothing, and
     *     an empty revision is a lie about their history.
     *
     * All of it inside ONE serialization block, which is why the steps talk to `backend` directly
     * instead of calling this class's own `checkpoint` and `commit` - those serialize too, and would
     * wait on the block they are already inside.
     */
    public async restoreRevision(
        projectPath: string,
        revision: string,
        options: VcsRestoreOptions = {},
    ): Promise<VcsRestoreResult> {
        // A session's version is fetched from the server, which is a request that needs the sign-in
        // - so it is where the sign-in question is put for a project that has not answered it, and
        // put before the queue for the reason `settleSessionUse` gives. Every other restore reads
        // only what this repository already holds.
        if (options.purpose === "live-session") {
            this.refuseDistrustedServerUse(projectPath);
            await this.settleSessionUse(projectPath, await this.remoteOriginOf(projectPath), "first-use");
        }
        return this.serialize(projectPath, async () => {
            // First and inside the lock, exactly as for a commit: an auto-save still owed would
            // otherwise land on top of the restored bytes moments after they were written.
            if (this.flushPendingSaves) {
                await this.flushPendingSaves(projectPath).catch((error) => {
                    this.app.logger.warn("[Vcs] Could not flush pending saves before restoring", error);
                });
            }

            const { session, backend } = await this.sessionFor(projectPath);
            const signedIn = this.projectServerSession(session.root, session.remoteOrigin);
            const globals = { ...session.globals, identity: this.resolveIdentity(options.identity, signedIn) };

            // Which of the two acts this is. The mechanics below are identical; what differs is the
            // two sentences the revisions carry - permanent repository content that a collaborator
            // reads - and where the version being written may be fetched from. See
            // `VcsRestoreOptions.purpose`.
            const live = options.purpose === "live-session";
            /**
             * The globals the version is READ through, which for a session is the sixth online call.
             *
             * ⚠ **Reads only.** The commits below stay on the session's offline globals, and that is
             * measured rather than tidy (§4.29): on a repository registered with a server, a
             * revision committed under `offline: false` cannot have its content read back by the
             * process that wrote it.
             *
             * Online because a session's version is one another machine has just pushed. Every other
             * restore is of a revision this repository already holds, and {@link globalsFor} explains
             * why nothing gets to open a socket without somebody having asked - joining a room is
             * somebody asking.
             */
            //
            // The account id rather than the version's author, as on every online call: a caller's
            // `identity` names who a revision is by and must never decide whose session a request
            // is made under. See `onlineIdentity`.
            const readGlobals = live
                ? { ...globals, offline: false, identity: this.onlineIdentity(signedIn) }
                : globals;

            const entries = await this.withServerSession(
                live ? signedIn : null,
                () => backend.listFilesAt(readGlobals, session.store, session.repositoryId, revision),
                live ? session.remoteOrigin : null,
            );
            const plan = planRevisionRestore({
                revision: entries,
                working: await readWorkingSetPaths(session.root),
            });

            const checkpoint = await backend
                .commitWorkingTree(globals, {
                    message: live ? CHECKPOINT_MESSAGES["live-session"] : CHECKPOINT_MESSAGES.restore,
                    kind: "checkpoint",
                })
                .catch((error) => {
                    // The ONLY tolerated failure, and it is not one: with nothing uncommitted there is
                    // nothing for a checkpoint to hold. Anything else stops the restore before a byte
                    // is written.
                    if (isNothingToCommit(error)) return null;
                    throw error;
                });
            this.app.logger.info(
                "[Vcs] Restoring", session.root, revision,
                `${plan.write.length} write(s), ${plan.remove.length} removal(s)`,
                checkpoint ? `checkpoint ${checkpoint.revision}` : "clean tree, no checkpoint",
            );

            const applied = await this.withServerSession(
                live ? signedIn : null,
                () => applyRevisionRestore({
                    projectPath: session.root,
                    plan,
                    source: {
                        read: (entry) => backend.readEntryBytes(
                            readGlobals,
                            session.store,
                            session.repositoryId,
                            entry,
                        ),
                    },
                }),
                live ? session.remoteOrigin : null,
            );

            let recordFailure: string | null = null;
            const recorded = await backend
                .commitWorkingTree(globals, {
                    // Composed here rather than sent from the renderer, for the reason on
                    // CHECKPOINT_MESSAGES: this sentence is permanent repository content, and a
                    // history whose entries read in whichever language happened to be selected that
                    // day is worse than one that reads in English throughout. The label is a
                    // revision number, which is not language.
                    message: live
                        ? VCS_LIVE_SESSION_MESSAGE
                        : composeRestoreMessage(
                            options.label?.trim() || revision.slice(0, RESTORE_MESSAGE_HASH_LENGTH),
                        ),
                    // A checkpoint rather than a commit for a session, because the author did not
                    // ask for it: the rail collapses checkpoints, and a room entered three times in
                    // an afternoon must not put three rows the author cannot act on into a history
                    // they read to find their own work.
                    kind: live ? "checkpoint" : "commit",
                })
                .catch((error) => {
                    if (isNothingToCommit(error)) return null;
                    // **Reported, not thrown**, and this is the one step where those differ. Past
                    // `applyRevisionRestore` the author's files ARE the old version; a throw here
                    // reaches the renderer as "the restore failed", after which it keeps the
                    // documents it had - which are now a version that is no longer on disk, one save
                    // away from being written back over the restored tree. So the operation SUCCEEDS
                    // with the failure in hand: the caller re-reads the working tree either way and
                    // says what did not happen. Every earlier step still throws, because before this
                    // line nothing of theirs has changed.
                    recordFailure = error instanceof Error ? error.message : String(error);
                    this.app.logger.error(
                        "[Vcs] Restored the working tree but could not record it as a version",
                        session.root, recordFailure,
                    );
                    return null;
                });

            return {
                from: revision,
                checkpoint,
                revision: recorded,
                recordFailure,
                filesWritten: applied.filesWritten,
                filesRemoved: applied.filesRemoved,
            };
        });
    }

    /**
     * What has changed in the working tree since the last commit, plus where this
     * branch stands against its remote.
     *
     * The paths in the result are REPOSITORY-RELATIVE while every write verb wants
     * absolute ones, so a caller that turns a status entry into a stage or restore
     * has to convert. Both are `string`, and Lore answers an unconverted relative
     * path with success and no work done.
     *
     * A file that differs only in Studio's own stamps is marked rather than left out - see
     * {@link markStampOnlyChanges}.
     */
    public async getStatus(projectPath: string): Promise<VcsStatus> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            return markStampOnlyChanges(await backend.getStatus(session.globals), {
                recorded: (revision, relative) => {
                    backend.repositoryPath(session.root, relative);
                    return backend.blobAt(session.globals, session.store, session.repositoryId, revision, relative);
                },
                working: (relative) => fs.readFile(backend.repositoryPath(session.root, relative)),
            });
        });
    }

    /**
     * Where this project stands: its identity, its head, and the branch that head is on.
     *
     * **A pure read, and it has to stay one.** This is what the status-bar cell and the switcher
     * menu ask on every project open and after every revision, so anything here that scanned
     * would turn an ambient readout into a writer of staged state (docs §4.17). `readBranchIdentity`
     * is `scan: false, revisionOnly: true` for exactly that reason.
     *
     * It used to walk the ENTIRE revision graph, unbounded, to produce a `revisionCount` that no
     * caller in the repository ever read. Deleting the field is what makes asking for the branch
     * cheap enough to ask often.
     */
    public async getInfo(projectPath: string): Promise<VcsRepositoryInfo> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            const identity = await backend.readBranchIdentity(session.globals);
            return {
                root: session.root,
                repositoryId: session.repositoryId,
                head: identity.head,
                headNumber: identity.headNumber,
                branch: identity.branch,
            };
        });
    }

    /**
     * Revisions, newest first.
     *
     * `includeDetails` costs one backend call PER REVISION - Lore has no batch metadata
     * verb - so it is opt-in rather than always on: a history panel that paid for it
     * unconditionally would open with a few hundred round trips on a long-lived
     * project. A revision that records no kind comes back with none, which is a real
     * answer (the first commit predates kinds) and not a default of either one.
     *
     * That one call is `revisionMetadataList`, which hands back EVERY key on the
     * revision, so the flag fills in the message, timestamp and author too - which is
     * what it is named for, all four rather than the kind alone. Measured on
     * a six-revision repository (median of nine): `revisionHistory` + 6 metadata calls
     * either way - 2.5ms without kinds, 7.1ms with, where the single-key read it replaces
     * accounted for 4.2ms of that against the whole map's 5.6ms. Asking for the kind and
     * then asking again for the rest would have been the only version that cost more.
     */
    public async getHistory(
        projectPath: string,
        limit = 0,
        options: { includeDetails?: boolean } = {},
    ): Promise<VcsHistoryEntry[]> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            const graph = await backend.readRevisionGraph(session.globals, limit);
            const ordered = [...graph.values()].sort((a, b) => b.number - a.number);

            const entries: VcsHistoryEntry[] = [];
            for (const node of ordered) {
                // Sequential on purpose. Re-entering Lore concurrently on one store is
                // not a contract this binding makes, and the whole point of a single
                // reused store handle is that calls take turns on it. Which is also why
                // the cache below matters: sequential per-revision calls are the cost the
                // rail's paging would otherwise re-pay on every press.
                const details = options.includeDetails
                    ? await this.revisionDetails(session, backend, node.revision)
                    : {};
                entries.push({
                    revision: node.revision,
                    number: node.number,
                    parents: node.parents,
                    // Spread rather than four assignments so a key the revision does not
                    // carry stays ABSENT instead of arriving as an explicit undefined -
                    // which survives the IPC hop as a present-but-null field.
                    ...details,
                });
            }
            return entries;
        });
    }

    /**
     * One revision's metadata, from the session cache once anything has read it.
     *
     * The reason the cache exists is on {@link VcsSession.details}. What is worth saying here is
     * what it does NOT do: it does not merge, and it does not refresh. A revision's metadata is
     * written once when the revision is made, so the first answer is the only answer - if a future
     * verb ever lets a revision be re-labelled, this is the line that has to be revisited.
     */
    private async revisionDetails(
        session: VcsSession,
        backend: VcsBackend,
        revision: LoreHex,
    ): Promise<RevisionDetails> {
        const cached = session.details.get(revision);
        if (cached) return cached;
        const details = await backend.readRevisionDetails(session.globals, revision);
        session.details.set(revision, details);
        return details;
    }

    /**
     * Raw bytes of one file at one revision - the input to Studio's diff engine.
     * Returned as a Buffer; the IPC layer is responsible for encoding it.
     */
    public async readBlob(request: VcsBlobRequest): Promise<Buffer> {
        return this.serialize(request.projectPath, async () => {
            const { session, backend } = await this.sessionFor(request.projectPath);
            // Lore silently *ignores* a path outside the repository rather than
            // rejecting it, so the guard has to happen here.
            backend.repositoryPath(session.root, request.path);
            return backend.blobAt(
                session.globals,
                session.store,
                session.repositoryId,
                request.revision,
                request.path,
            );
        });
    }

    /**
     * The same file as the working tree holds it now - {@link readBlob}'s other side.
     *
     * Outside the per-project serialization, and that is the point rather than an oversight: it
     * touches no store handle and no session, so queueing it behind an in-flight commit would make
     * looking at a sprite wait on a write it has nothing to do with. What it reads may therefore be
     * mid-restore, which is the same thing the author would see by opening the file themselves.
     */
    public async readWorkingFile(request: VcsWorkingFileRequest): Promise<Buffer> {
        return readWorkingSetFile(request.projectPath, request.path);
    }

    /** Batched sibling of readBlob; reuses one revision-tree handle. */
    public async readBlobs(
        projectPath: string,
        revision: string,
        paths: readonly string[],
    ): Promise<Map<string, Buffer>> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            for (const relative of paths) backend.repositoryPath(session.root, relative);
            return backend.blobsAt(session.globals, session.store, session.repositoryId, revision, paths);
        });
    }

    /**
     * Every document at one revision, read in a single pass over its tree.
     *
     * This is what "the workspace shows a past revision" reads through, so it answers
     * the two questions that per-path reads cannot:
     *
     *  - **absent is `null`, not a throw** - a document added after the revision has to
     *    put its editor in the same "missing, use defaults" state as at project open;
     *  - **one round trip** - the first read of a revision on a project with a remote
     *    fetches fragments over the network (docs/version-control.md §6), and nine
     *    document services asking one path at a time would pay that latency nine times.
     *
     * With no `paths`, the caller gets every file whose name matches `suffixes` and
     * whose size is within `maxBytes`. Both filters exist because the tree also holds
     * the author's assets: a project with 400MB of art would otherwise base64 the lot
     * across IPC to answer "what did this scene look like?".
     */
    public async readRevisionDocuments(
        projectPath: string,
        revision: string,
        options: { paths?: readonly string[]; suffixes?: readonly string[]; maxBytes?: number } = {},
    ): Promise<Map<string, Buffer | null>> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            if (options.paths) {
                // Lore silently *ignores* a path outside the repository rather than
                // rejecting it, so the guard has to happen here - same as readBlob.
                for (const relative of options.paths) backend.repositoryPath(session.root, relative);
            }
            const suffixes = options.suffixes ?? [".json"];
            const maxBytes = options.maxBytes ?? DEFAULT_REVISION_DOCUMENT_MAX_BYTES;
            return backend.documentsAt(
                session.globals,
                session.store,
                session.repositoryId,
                revision,
                {
                    paths: options.paths,
                    accept: (entry) => entry.size <= maxBytes
                        && suffixes.some((suffix) => entry.path.toLowerCase().endsWith(suffix)),
                },
            );
        });
    }

    /**
     * Write one revision out as a project directory the compile path can be pointed at, and answer
     * where it landed and what it cost.
     *
     * Dev Mode's reason for existing: while the workspace shows a past revision, Run has to compile
     * that revision rather than the working tree. See `revisionSnapshot.ts`
     * for where the directory lives, what it deliberately leaves out, and why.
     *
     * Inside the per-project serialization, so a materialisation and a commit cannot interleave on one
     * store handle. That also means a launch waits behind an in-flight commit rather than racing it,
     * which is the right order: the revision it is about to read is only complete once that commit is.
     */
    public async materializeRevisionSnapshot(
        projectPath: string,
        revision: string,
        options: { onProgress?: (message: string) => void } = {},
    ): Promise<RevisionSnapshotResult> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            return materializeRevisionSnapshot({
                projectPath: session.root,
                revision,
                onProgress: options.onProgress,
                source: {
                    // One tree walk for the whole revision, then the bytes by address. On a project
                    // with a remote the first read fetches fragments over the network
                    // (docs/version-control.md §6), which is why the walk is not repeated per file.
                    list: () => backend.listFilesAt(
                        session.globals,
                        session.store,
                        session.repositoryId,
                        revision,
                    ),
                    read: (entry) => backend.readEntryBytes(
                        session.globals,
                        session.store,
                        session.repositoryId,
                        entry,
                    ),
                },
            });
        });
    }

    /** Paths that differ between two revisions - the filter before diffing. */
    public async getChangedPaths(projectPath: string, from: string, to: string): Promise<string[]> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            return backend.changedPaths(session.globals, from, to);
        });
    }

    /**
     * base / mine / theirs for one path, base64-encoded for transport.
     * `base` is undefined when the sides share no ancestor or the file is new on
     * both - an add/add, which must not be treated as an empty base.
     */
    public async getThreeWay(
        projectPath: string,
        mine: string,
        theirs: string,
        filePath: string,
    ): Promise<VcsThreeWayResult> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            backend.repositoryPath(session.root, filePath);
            const result = await backend.threeWay(
                session.globals,
                session.store,
                session.repositoryId,
                mine,
                theirs,
                filePath,
            );
            return {
                baseRevision: result.baseRevision,
                base: result.base ? result.base.toString("base64") : undefined,
                mine: result.mine.toString("base64"),
                theirs: result.theirs.toString("base64"),
            };
        });
    }

    /**
     * What changed between two revisions, as changes rather than as bytes.
     *
     * **Cached per session, and that is safe because revisions are immutable** - the same pair can
     * never answer differently, which is the identical argument {@link VcsSession.details} rests
     * on. A failed read is deliberately NOT cached: it is a fact about this process rather than
     * about the revisions - the measured case is a process that cannot read back what it wrote
     * with an online commit (docs/version-control.md §4.29) - and caching it would leave a session
     * answering with a failure that has already passed.
     *
     * Inside the per-project queue like every other verb, so a comparison and a commit cannot
     * interleave on one store handle.
     */
    public async diffRevisions(projectPath: string, from: string, to: string): Promise<VcsRevisionDiffResult> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            const key = `${from}..${to}`;
            const cached = session.diffs.get(key);
            if (cached) return cached;

            const reader = this.revisionEntryReader(session, backend);
            const result = await diffRevisions(
                {
                    changedPaths: (a, b) => backend.changedPaths(session.globals, a, b),
                    entriesAt: reader.entriesAt,
                    readAt: reader.readAt,
                },
                { from, to, onDegrade: (reason) => this.app.logger.info("[Vcs] Diff degraded:", reason) },
            );

            if (!result.readFailure) {
                this.rememberDiff(session, key, result);
            }
            return result;
        });
    }

    /**
     * What the author has changed since the last version.
     *
     * **Never cached, and the rule has no exceptions.** The working tree changes under Studio
     * between any two calls - by the author's own editing, by an auto-save, by their other tools -
     * so a remembered answer is a list of changes that may no longer exist, shown beside files that
     * no longer match it. It is also the input to the resolve flow, where a stale row means taking a
     * side on a change that is not there.
     *
     * The status read underneath scans, which is not a pure operation (§4.17), so this must be
     * called because someone asked and never on a timer.
     */
    public async diffWorkingTree(projectPath: string): Promise<VcsWorkingTreeDiffResult> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            const reader = this.revisionEntryReader(session, backend);
            return diffWorkingTree(
                {
                    status: () => backend.getStatus(session.globals),
                    entriesAt: reader.entriesAt,
                    readAt: reader.readAt,
                    // Both of these go through the backend's own guard rather than a `path.join`:
                    // a status entry is repository-relative text and these are the lines that
                    // would otherwise reach any file on the disk (§4.16 - the compiler cannot tell
                    // the two directions of path apart).
                    statWorking: async (relative) => {
                        const absolute = backend.repositoryPath(session.root, relative);
                        return fs.stat(absolute).then((stat) => ({ size: stat.size })).catch(() => null);
                    },
                    // A positioned read that stops after `length` bytes, which is what makes
                    // classifying an extensionless asset by its header affordable. `open` plus
                    // one `read` rather than a stream: the length is a few dozen bytes and the
                    // handle is closed on the way out however the read went.
                    readWorkingHead: async (relative, length) => {
                        const absolute = backend.repositoryPath(session.root, relative);
                        const handle = await fs.open(absolute, "r").catch(() => null);
                        if (!handle) {
                            return null;
                        }
                        try {
                            const buffer = Buffer.alloc(length);
                            const { bytesRead } = await handle.read(buffer, 0, length, 0);
                            return buffer.subarray(0, bytesRead);
                        } catch {
                            return null;
                        } finally {
                            await handle.close().catch(() => undefined);
                        }
                    },
                    readWorking: async (relative) => {
                        const absolute = backend.repositoryPath(session.root, relative);
                        return fs.readFile(absolute).catch(() => null);
                    },
                },
                { onDegrade: (reason) => this.app.logger.info("[Vcs] Diff degraded:", reason) },
            );
        });
    }

    /**
     * The two revision-side ports a comparison needs, sharing **one tree walk per revision**.
     *
     * The pairing is the point. `entriesAt` walks a revision's tree and reads nothing;
     * `readAt` then fetches blobs by the addresses that walk already produced, so it never
     * walks again. Issuing the two as independent calls onto the backend would walk twice, and
     * on a project with a remote the first walk of a revision can go to the network
     * (docs/version-control.md §6) - which is the same reason the reads are batched rather than
     * taken one document at a time.
     *
     * The memo lives for one comparison. Revisions are immutable, so caching it longer would be
     * sound, but a whole project's file list per revision is not a thing to hold onto for a
     * cache that already keeps the finished answers.
     */
    private revisionEntryReader(session: VcsSession, backend: VcsBackend): {
        entriesAt: (revision: string) => Promise<ReadonlyMap<string, RevisionFileEntry>>;
        readAt: (revision: string, paths: readonly string[]) => Promise<ReadonlyMap<string, Buffer | null>>;
    } {
        const walked = new Map<string, Promise<Map<string, RevisionFileEntry>>>();
        const entriesAt = (revision: string): Promise<Map<string, RevisionFileEntry>> => {
            const pending = walked.get(revision)
                ?? backend.entriesAt(session.globals, session.store, session.repositoryId, revision);
            walked.set(revision, pending);
            return pending;
        };
        return {
            entriesAt,
            readAt: async (revision, paths) => {
                const entries = await entriesAt(revision);
                const out = new Map<string, Buffer | null>();
                for (const path of paths) {
                    const entry = entries.get(path.replace(/\\/g, "/"));
                    // Absent is an answer rather than a failure: it is what tells an addition
                    // from a removal. Only a read that fails throws.
                    out.set(path, entry
                        ? await backend.readEntryBytes(session.globals, session.store, session.repositoryId, entry)
                        : null);
                }
                return out;
            },
        };
    }

    /**
     * Remember one comparison, dropping the oldest once the cap is reached.
     *
     * Insertion order rather than recency: `Map` preserves it for free, and the access pattern this
     * bounds is walking a history rail, where the oldest entry is also the one furthest from where
     * the author is looking.
     */
    private rememberDiff(session: VcsSession, key: string, result: VcsRevisionDiffResult): void {
        if (session.diffs.size >= MAX_CACHED_REVISION_DIFFS) {
            const oldest = session.diffs.keys().next();
            if (!oldest.done) session.diffs.delete(oldest.value);
        }
        session.diffs.set(key, result);
    }

    /** Common ancestor of two revisions. Computed locally; Lore exposes no such API. */
    public async getMergeBase(projectPath: string, a: string, b: string): Promise<string | undefined> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            // The current-branch graph cannot contain the incoming tip of an ordinary
            // cross-branch comparison. Read both ancestries before asking for their base;
            // otherwise the revision reader must answer "no common ancestor" for a fork
            // that has one and every caller inherits an add/add-shaped result.
            const graph = await backend.readMergeGraph(session.globals, [a, b]);
            return backend.mergeBase(graph, a, b);
        });
    }

    // -- remote ---------------------------------------------------------------

    /**
     * The server this project syncs with, or null when it has none.
     *
     * A pure LOCAL read - it reads the repository's own config file through the backend
     * and opens no socket - so it is safe to ask whenever a panel wants to know whether
     * to offer the remote controls at all. Everything below it is not.
     */
    public async getRemote(projectPath: string): Promise<string | null> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            return backend.readRemote(session.globals);
        });
    }

    /**
     * Connect this project to a server, or disconnect it by passing null.
     *
     * **Connecting is two acts, and doing only the first is the trap this method exists to
     * avoid.** Writing the address makes push and sync work; it does NOT make the project
     * clonable. Measured: a project that was only pointed at a server pushes successfully,
     * reports `remoteBranchExists: true`, and answers `Not found` to every clone - by name,
     * by repository id, and by its own name. The collaboration looks finished from the one
     * machine that set it up and does not exist from any other. So the address is written
     * AND the repository is registered, or neither happens.
     *
     * Which is why this needs the network, while {@link getRemote} does not. Rolled back on
     * a failed registration rather than left half-done: an address in the config with
     * nothing behind it is exactly the state above.
     *
     * **The session is closed around the write.** The backend reads the config when a
     * store is opened, so rewriting it under a live session would leave every later call in
     * that session dialling the OLD address - a failure that looks like the setting did not
     * save, on a screen that says it did.
     *
     * Disconnecting is purely local and cannot fail that way: it writes the unconfigured
     * placeholder and leaves whatever is on the server alone.
     */
    public async setRemote(projectPath: string, url: string | null): Promise<void> {
        const root = projectRoot(projectPath);
        // Connecting registers the repository on the server, which is a request made as this
        // project - so an untrusted project may not, and one that has not been asked whether it uses
        // the sign-in held for that server is asked here, before anything is closed or written.
        // Disconnecting reaches nothing and needs neither.
        const origin = url ? parseVcsRemoteUrl(url)?.origin ?? null : null;
        if (url) {
            this.refuseDistrustedServerUse(root);
            await this.settleSessionUse(root, origin, "first-use");
        }
        // Read BEFORE the session is closed, and needed only for the connect path: the
        // registration has to carry this project's own repository id, or the name on the
        // server would resolve to a different repository than the one that pushes to it.
        const repositoryId = url ? (await this.getInfo(projectPath)).repositoryId : null;
        const previous = url ? await this.getRemote(projectPath) : null;

        // Outside the queue on purpose: `closeProject` serializes internally, and calling
        // it from inside our own block would wait on the block it is already in.
        await this.closeProject(projectPath);
        return this.serialize(projectPath, async () => {
            const backend = await this.requireBackend();
            // A read that queued while the session was closing ran before this, and opened another
            // on the address about to be replaced. Kept, it went on answering for the old one: a
            // project just connected read as having no sign-in at its server.
            await this.releaseOpened(projectKey(projectPath));
            await backend.writeRemote(root, url);
            if (!url || !repositoryId) {
                this.app.logger.info("[Vcs] Disconnected from server", root);
                return;
            }
            try {
                await backend.publishToRemote(
                    {
                        ...this.globalsFor(root, { online: true }),
                        // Registering the repository is an online call like any other, so it
                        // needs the account id when this project uses a sign-in for the server it
                        // is being registered on.
                        identity: this.onlineIdentity(this.projectServerSession(root, origin)),
                    },
                    { url, repositoryId },
                );
            } catch (error) {
                // A server that refused because this installation has not signed in never
                // got as far as registering anything, so there is no half-made state to
                // undo - and the address is the one thing worth keeping, because signing
                // in is only reachable from a project that has a server. Putting it back
                // is what made the two steps circular: no address, no sign-in; no sign-in,
                // no address, on exactly the servers that ask who is calling.
                //
                // Every other failure still rolls back, for the reason it always did: a
                // half-registered address leaves the project able to push and unable to be
                // cloned.
                if (!vcsSignInRequired(error instanceof Error ? error.message : String(error))) {
                    await backend.writeRemote(root, previous).catch(() => undefined);
                }
                throw error;
            }
            this.app.logger.info("[Vcs] Connected to server", root, url);
        });
    }

    /**
     * Turn a team project into a personal one, from outside it.
     *
     * The launcher's twin of the workspace's own "convert to personal project"
     * (`TeamDocumentsService.detach`), and it leaves the project in the same state: what is on disk
     * recorded as a version, the address gone, and the team-documents store marked `detached` with
     * the address it came from - so opening it later offers to reconnect, and reconnecting sends
     * what changed since against what the two sides last agreed, exactly as coming back online does.
     * The store's `state` is the one the last session left; nothing here can read the server.
     *
     * This project's answer about the server's sign-in goes too, so a server added again later
     * asks afresh. Nothing is sent and nothing on the server is touched.
     *
     * The caller has made sure no window has the project open - {@link setRemote} closes the
     * session around the write, and a workspace holding one would go on reading the old address.
     */
    public async detachProject(projectPath: string): Promise<void> {
        const root = projectRoot(projectPath);
        const origin = readRemoteOrigin(root);
        const remote = await this.getRemote(root).catch(() => null);
        await this.commit(root, { message: "Made a personal copy of the team project" }).catch((error) => {
            if (!isNothingToCommit(error)) throw error;
        });
        await this.setRemote(root, null);
        if (origin) {
            this.app.getGlobalState().set(SESSION_USES_KEY, withoutSessionUse(this.sessionUses(), origin, root));
        }
        await markTeamDocumentsDetached(root, remote && isVcsRemoteConfigured(remote) ? remote : null)
            .catch((error: unknown) => {
                // The address is already gone, which is the conversion; what this loses is only the
                // offer to reconnect later.
                this.app.logger.warn("[Vcs] Converted", root, "without recording where it came from:", error);
            });
        this.app.logger.info("[Vcs] Converted to a personal project", root);
    }

    /**
     * Which sign-in this project uses at its server, and which one it could.
     *
     * **Two stores have to agree**, and asking only one of them is how this goes wrong. Studio
     * records the account a token named; the backend records the token itself, in a per-user
     * store outside any repository that the author's own `lore` CLI can also clear. A record
     * here with nothing behind it there is an interface saying "signed in as Ada" over a
     * connection that will be refused - so the backend is asked, and a record it does not
     * recognise is dropped rather than shown.
     *
     * **A sign-in held for the server is not one the project uses.** Where the author has not said
     * this project uses it, or has said it does not, `session` is null and the sign-in comes back
     * as `available` - so the panel can offer it by name instead of saying nobody is signed in. It
     * never asks: see {@link useServerSession} for the one call here that does.
     *
     * A local read, so a panel may ask on opening - except where the backend has lost a sign-in
     * Studio still holds, when the token is presented again (see {@link confirmStoredSession}).
     */
    public async getServerSession(projectPath: string): Promise<VcsProjectServerSession> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            const standing = this.sessionStandingOf(session.root, session.remoteOrigin);
            switch (standing.kind) {
                case "granted":
                    return {
                        session: await this.confirmStoredSession(backend, session, standing.session),
                        available: null,
                        declined: false,
                    };
                case "none":
                    return { session: null, available: null, declined: false };
                default:
                    return { session: null, available: standing.session, declined: standing.kind === "declined" };
            }
        });
    }

    /**
     * Ask the author whether this project uses the sign-in held for its server, and answer with
     * where that leaves it.
     *
     * What the Team panel's "use this sign-in" row does. It asks even where the answer was once no:
     * pressing it is the author asking again. The question goes up in a window of its own and the
     * answer is recorded here - nothing the caller sends can stand in for it.
     *
     * `remoteOrigin` puts the same question about a server the project is not connected to: the
     * server picker, where an author has just chosen where the project goes and what that server
     * holds cannot be read for this project until they have said it uses the sign-in there. The
     * answer comes back about that server, from the record alone - nothing is shown as signed in
     * on the strength of it, so the backend is not asked to confirm it.
     */
    public async useServerSession(projectPath: string, remoteOrigin?: string): Promise<VcsProjectServerSession> {
        this.refuseDistrustedServerUse(projectPath);
        const own = await this.remoteOriginOf(projectPath);
        const asked = remoteOrigin ?? own;
        await this.settleSessionUse(projectPath, asked, "explicit");
        if (asked === own) return this.getServerSession(projectPath);
        const standing = this.sessionStandingOf(projectPath, asked);
        switch (standing.kind) {
            case "granted":
                return { session: standing.session, available: null, declined: false };
            case "none":
                return { session: null, available: null, declined: false };
            default:
                return { session: null, available: standing.session, declined: standing.kind === "declined" };
        }
    }

    /**
     * Tell this account's trust store to believe a server's certificate authority.
     *
     * **This is the only method in Studio that changes a setting belonging to the
     * operating system**, and it exists because the alternative was not a worse
     * experience but an impossible one: the command an author was told to ask for names a
     * certificate file that lives on the server, so it could not be run on their machine.
     *
     * See `authorityTrust.ts` for what trusting an authority costs if that decision is
     * wrong.
     *
     * ⚠ **The consent is this process's to establish, not the caller's to assert.** The author
     * decides in a trust window, and a press there is the only thing that may reach this - so
     * `promptWindow` has to be a trust window this process opened for a request it recorded
     * itself ({@link putAuthorityTrustRequestTo}), and the certificate has to be that request's.
     * That window was opened on the address and fingerprint recorded here, so what the author
     * read is what gets installed. A caller that is any other window, or that names any other
     * file, is refused: a probe writes a certificate for whatever host it is pointed at, and
     * "it is a file Studio wrote" was never evidence that anybody had been asked.
     *
     * **The file is checked as well as the path.** It has to sit in Studio's own directory, and
     * it has to still hold the certificate whose fingerprint was shown: the path is handed to
     * the platform's install command, and what that command reads is what the account trusts.
     */
    public async trustAuthority(
        certificatePath: string,
        promptWindow: object,
    ): Promise<{ installed: boolean; output: string }> {
        const request = this.authorityTrustRequests.promptedIn(promptWindow);
        if (request === null) {
            throw new Error("No server is waiting to be trusted from this window.");
        }
        const directory = authorityDirectory(this.app.getUserDataDir());
        const target = path.resolve(certificatePath);
        if (
            target !== path.resolve(request.authority.path)
            || path.dirname(target) !== path.resolve(directory)
            || !target.endsWith(".crt")
        ) {
            throw new Error("That certificate is not one this installation wrote.");
        }
        if (!(await this.holdsAuthority(target, request.authority.fingerprint))) {
            throw new Error("That certificate is not one this installation wrote.");
        }

        const outcome = await runAuthorityInstall(authorityInstallPlan(target));
        if (outcome.installed) {
            // The platform's store has it now, and this process cannot see it there: node
            // read that store once, when it first needed it, and answers from that reading
            // for as long as it runs. The copy is what the probe that follows this - and
            // the sign-in after that - build their chain against, so that pressing the
            // button is the end of the matter rather than the first half of it.
            await rememberAcceptedAuthority(this.app.getUserDataDir(), target);
        }
        this.app.logger.info(
            "[Vcs]", outcome.installed ? "Trusted" : "Failed to trust",
            "the authority presented by", (await readAuthorityHost(target)) ?? "an unrecorded server", "from", target,
            outcome.installed ? "" : `- ${outcome.output}`,
        );
        return outcome;
    }

    /** Whether the file at `target` is a certificate with this SHA-256 fingerprint. */
    private async holdsAuthority(target: string, fingerprint: string): Promise<boolean> {
        try {
            const held = new X509Certificate(await fs.readFile(target));
            const wanted = fingerprintKey(fingerprint);
            return wanted !== "" && fingerprintKey(held.fingerprint256) === wanted;
        } catch {
            // Gone, unreadable, or not a certificate: none of them is the one that was shown.
            return false;
        }
    }

    /**
     * Take the trust request a window's last probe raised, to put it to the author.
     *
     * `askedBy` is the window asking for the trust window to be raised, and `fingerprint` the
     * authority it says it means. Null unless that is the authority this process's own probe found
     * for that same window - see `authorityTrustRequests.ts`. What comes back is this process's
     * record, and it is what the trust window is opened on.
     */
    public takeAuthorityTrustRequest(askedBy: object, fingerprint: string): AuthorityTrustRequest | null {
        return this.authorityTrustRequests.take(askedBy, fingerprint);
    }

    /** Record that `promptWindow` is the trust window opened for `request`; only it may install it. */
    public putAuthorityTrustRequestTo(promptWindow: object, request: AuthorityTrustRequest): void {
        this.authorityTrustRequests.putTo(promptWindow, request);
    }

    /** A trust window has closed: whatever it was opened for can no longer be installed from it. */
    public settleAuthorityTrustRequest(promptWindow: object): void {
        this.authorityTrustRequests.settle(promptWindow);
    }

    /**
     * Stop this project using the sign-in held for its server.
     *
     * **Per project, not per server.** The sign-in is the machine's and other projects may use it;
     * signing out here is this project's answer changing to no, recorded like any other no, and
     * the other projects - and the sign-in itself - are left as they were. Taking the account off
     * the machine altogether is {@link forgetServer}, which Settings does and which says which
     * projects it will affect.
     *
     * Local: nothing is sent, and the backend's store is not touched.
     */
    public async signOut(projectPath: string): Promise<void> {
        return this.serialize(projectPath, async () => {
            const { session } = await this.sessionFor(projectPath);
            if (!session.remoteOrigin || this.storedServerSession(session.remoteOrigin) === null) return;
            this.recordSessionUse(session.root, session.remoteOrigin, null);
        });
    }

    /**
     * Ask an address what is behind it, before anything has been added.
     *
     * The first thing that happens when somebody is handed a server, and the only call here
     * that takes neither a project nor a session: there is nothing yet to take. It is not
     * serialized for the same reason - it holds no repository and touches no store, so there
     * is nothing for a second one to collide with.
     *
     * Writes nothing but the authority's certificate, and only where the answer is that this
     * machine does not trust the server yet. That file is written before the author is asked
     * anything, because the fingerprint they are shown has to be that file's - it is the file
     * the install names.
     *
     * `askedBy` is the window the probe was made for, where it was made for one. An untrusted
     * answer is then recorded as a trust request of that window's, which is the only way an
     * authority becomes something the author can be asked about - and so the only way one is ever
     * installed. A probe nobody's window asked for raises none.
     */
    public async probeServer(address: string, askedBy?: object): Promise<VcsServerProbe> {
        const probe = await probeVcsServer(address, { userDataDir: this.app.getUserDataDir() });
        if (askedBy !== undefined) {
            this.authorityTrustRequests.noteProbe(askedBy, probe);
        }
        // The address rather than the answer's, which a refused one does not carry.
        this.app.logger.info("[Vcs] Probed", address, "-", probe.kind);
        return probe;
    }

    /**
     * Every server this installation is signed in to.
     *
     * A read of Studio's own record, with no project and no socket: a session belongs to
     * the machine, and Settings lists them with nothing open. Confirming each one against
     * the backend's store is deliberately not done here - that is a call per server, and
     * this answers a panel that opens.
     *
     * Each carries `usedBy`, the projects the author said use it, so the list that offers to sign
     * out of a server says which projects that signs out.
     */
    public listServers(): VcsServerSession[] {
        const uses = this.sessionUses();
        if (uses.length === 0) return this.storedServerSessions();
        const names = this.recentProjectNames();
        return this.storedServerSessions().map((session) => ({
            ...session,
            usedBy: sessionUsers(uses, session, (projectPath) => names.get(normalizeProjectPath(projectPath)) ?? null),
        }));
    }

    /**
     * What the recent-projects list calls each project, keyed by project identity.
     *
     * The name an author sees in the launcher, so a list of the projects a sign-in serves reads the
     * way the list they open those projects from does. A project not in it is named by its folder.
     */
    private recentProjectNames(): Map<string, string> {
        const stored = this.app.getGlobalState().get("app.recentProjects");
        const names = new Map<string, string>();
        if (!Array.isArray(stored)) return names;
        for (const entry of stored as Array<{ path?: unknown; name?: unknown }>) {
            if (typeof entry?.path === "string" && typeof entry.name === "string" && entry.name.trim()) {
                names.set(normalizeProjectPath(entry.path), entry.name.trim());
            }
        }
        return names;
    }

    /**
     * Sign in to the server a token names, rather than to a project's server.
     *
     * **This is what makes a server a thing of its own rather than a property of a
     * project.** Nothing tells this where to present the token: it is read first and its own
     * audience says both where to sign in and which server the session is for. Pasting a
     * token is then the whole of adding a server.
     *
     * It is also the only way a stored session is written with a token, and it writes the two
     * together: the session, the sealed token and the refresh token for a server are replaced in
     * one go, so none of them is ever left beside another sign-in's address.
     *
     * The two addresses are corrections rather than fields: a plain `loreserver` mints
     * tokens that name neither, and for those the panel asks once, after this has answered
     * that the token says nothing.
     */
    public async addServer(
        options: {
            authUrl: string;
            remoteUrl: string;
            token: string;
            /**
             * What the server said it is, from the answer the wizard already has.
             *
             * Not read again here: the address has just been reached and what answered is
             * on screen in front of the author. Absent for a path that never probed, and
             * then the session records the address alone, exactly as it did before.
             */
            description?: VcsServerDescription;
            /**
             * The project this sign-in was made from, where it was made from one.
             *
             * The window's own project, never a name the request carried: signing in from inside a
             * project is that project's answer to the question every other project is asked, so it
             * uses the sign-in from then on. Absent from Settings and the launcher, whose sign-ins
             * serve no project until one is asked.
             */
            forProject?: string;
        },
    ): Promise<{ session: VcsServerSession; servers: VcsServerSession[] }> {
        const backend = await requireVcsBackend();
        // Reading the token is also how a paste that is not a token is refused before
        // anything is opened: it throws the same coded refusal the panel already draws.
        const read = backend.readSignInToken(options.token);
        const remoteUrl = options.remoteUrl.trim() || read.remotes[0] || "";
        if (!remoteUrl) {
            throw new backend.VcsSignInError(
                { kind: "server" },
                "This token does not say which server it is for, so the address has to be typed.",
            );
        }
        // The record this would be written over, found under the key the sign-in files it by and
        // set against the address the sign-in resolves to - both worked out by the backend's own
        // rules, ahead of it, so that nothing has been sent anywhere when this refuses.
        this.refuseSignInElsewhere(
            backend,
            parseVcsRemoteUrl(remoteUrl)?.origin ?? remoteUrl.trim(),
            backend.signInAddressFor(read, options.authUrl),
        );

        // No repository: the store this writes is per-user and outside any of them. The
        // backend wants the field, and an empty one is what the calls that have no project
        // pass - the same shape `clone` signs in under.
        const signedIn = describeServerSession(
            await backend.signInToServer(
                { repositoryPath: "", offline: false, cache: false },
                {
                    remoteUrl,
                    authUrl: options.authUrl,
                    token: options.token,
                    userDataDir: this.app.getUserDataDir(),
                },
            ),
            options.description,
        );

        const servers = [
            ...this.storedServerSessions().filter((stored) => stored.remoteOrigin !== signedIn.remoteOrigin),
            signedIn,
        ];
        this.writeStoredServerSessions(servers);
        if (options.forProject) {
            this.recordSessionUse(options.forProject, signedIn.remoteOrigin, signedIn.account.userId);
        }
        // Sealed here rather than at the sign-in, because this is the one path that
        // has the token and knows which server it turned out to be for. A machine
        // that cannot seal keeps none, and the calls that want one say so.
        // A browser sign-in brought a refresh token with it; a pasted or password token did
        // not, and replacing a browser sign-in with one of those ends the old refresh token.
        const pending = this.pendingRefresh.get(options.token);
        this.pendingRefresh.delete(options.token);
        if (pending !== undefined) {
            rememberServerRefreshToken(this.app.getGlobalState(), signedIn.remoteOrigin, pending.refreshToken);
        } else {
            forgetServerRefreshToken(this.app.getGlobalState(), signedIn.remoteOrigin);
        }
        if (!rememberServerToken(this.app.getGlobalState(), signedIn.remoteOrigin, options.token)) {
            this.app.logger.warn(
                "[Vcs] Kept no token for", signedIn.remoteOrigin,
                "- this machine cannot seal one, so its project list will ask for it again",
            );
        } else {
            this.onServerToken?.(signedIn.remoteOrigin);
        }
        this.app.logger.info(
            "[Vcs] Added server", signedIn.remoteOrigin, "at", signedIn.authUrl,
            "as", signedIn.account.username || signedIn.account.displayName,
        );
        return { session: signedIn, servers };
    }

    /**
     * Ask one server what it is now, and record the answer.
     *
     * **Goes to the network**, which is why it is asked for rather than done while a list
     * is drawn: a session records what the server said the day it was added, and reading
     * that afresh is one request per server against a machine that may not be on.
     *
     * The one call that changes a stored session without a token: nothing here touches the
     * account, the addresses or the sign-in, so a server that answers under a new name is
     * still the same server signed in to by the same person. A server that does not answer
     * leaves the record exactly as it was - the last thing it said about itself is better
     * than nothing at all, and a machine that is off is not a server that was renamed.
     */
    public async refreshServer(remoteOrigin: string): Promise<VcsServerSession[]> {
        const stored = this.storedServerSession(remoteOrigin);
        if (!stored) return this.storedServerSessions();

        const address = serverAddressForAuthUrl(stored.authUrl);
        if (!address) return this.storedServerSessions();

        const probe = await probeVcsServer(address, { userDataDir: this.app.getUserDataDir() });
        if (probe.kind !== "ready") {
            this.app.logger.info("[Vcs] Asked", remoteOrigin, "what it is -", probe.kind);
            return this.storedServerSessions();
        }
        // A probe answers about the machine a description names, which is not always the one that
        // was asked. Only this server's account of itself belongs on this server's record.
        if (probe.address !== address) {
            this.app.logger.info("[Vcs] Asked", remoteOrigin, "what it is - it described", probe.address);
            return this.storedServerSessions();
        }

        const servers = this.storedServerSessions().map((session) => (
            session.remoteOrigin === stored.remoteOrigin
                ? describeServerSession(session, probe.discovery)
                : session
        ));
        this.writeStoredServerSessions(servers);
        this.app.logger.info(
            "[Vcs] Refreshed", remoteOrigin, "-", probe.discovery.name, probe.discovery.version,
        );
        return servers;
    }

    /**
     * Take a server off this machine, the stored token with it.
     *
     * **Per server, not per project**: every project that used this sign-in stops, and their
     * answers go too. Stopping one project is {@link signOut}.
     *
     * The record goes even where the backend could not be asked to drop its token. An
     * entry that cannot be removed because the machine is offline is a worse answer than
     * a token left behind: the second is written to the log and can be cleared by signing
     * in again, the first is a list nobody can correct.
     */
    public async forgetServer(remoteOrigin: string): Promise<VcsServerSession[]> {
        const stored = this.storedServerSession(remoteOrigin);
        if (!stored) return this.storedServerSessions();

        const backend = await requireVcsBackend().catch(() => null);
        if (backend) {
            await backend
                .signOutOfServer(
                    { repositoryPath: "", offline: false, cache: false },
                    { authUrl: stored.authUrl, userId: stored.account.userId },
                )
                .catch((error: unknown) => {
                    this.app.logger.warn(
                        "[Vcs] Removed", stored.remoteOrigin,
                        "without clearing its token:", error instanceof Error ? error.message : String(error),
                    );
                });
        }

        const servers = this.storedServerSessions()
            .filter((other) => other.remoteOrigin !== stored.remoteOrigin);
        this.writeStoredServerSessions(servers);
        forgetServerToken(this.app.getGlobalState(), stored.remoteOrigin);
        forgetServerRefreshToken(this.app.getGlobalState(), stored.remoteOrigin);
        // Every project's answer about this server goes with it, the noes included. A server added
        // again later is a new question for each project, asked about whichever account it is then.
        this.app.getGlobalState().set(SESSION_USES_KEY, withoutSessionUsesAt(this.sessionUses(), stored.remoteOrigin));
        this.app.logger.info("[Vcs] Removed server", stored.remoteOrigin);
        return servers;
    }

    /**
     * Exchange a username and password for a token, on a server that offers it.
     *
     * **The one server call here that takes an address rather than a `remoteOrigin`**, and
     * it has to: it is asked before this installation has signed in to anything, so there
     * is no session to look the address up in. What comes back is the same token an
     * operator would have minted, and the caller adds the server with it exactly as if it
     * had been pasted.
     *
     * The password is handed to one request and kept by nothing - not by this class, not
     * in the log, and not in whatever is passed back.
     */
    public async signInWithPassword(
        authUrl: string,
        username: string,
        password: string,
        code?: string,
    ): Promise<VcsPasswordSignInOutcome> {
        const outcome = await signInWithPassword({
            authUrl,
            username,
            password,
            ...(code === undefined ? {} : { code }),
            userDataDir: this.app.getUserDataDir(),
        });
        this.app.logger.info(
            "[Vcs] Password sign-in",
            authUrl,
            outcome.ok ? "accepted" : outcome.reason,
        );
        return outcome;
    }

    /**
     * Sign in through the system browser, on a server that offers it (`oauth`).
     *
     * Answers the token exactly as a password sign-in does, so the caller adds the server
     * with it the same way. The refresh token that came with it is held here until that
     * happens, and sealed beside the token then.
     */
    public async signInWithBrowser(authUrl: string): Promise<VcsBrowserSignInOutcome> {
        const outcome = await signInWithBrowser({
            authUrl,
            deviceName: `${os.hostname().replace(/\.local$/, "")}`,
            userDataDir: this.app.getUserDataDir(),
            // Held to the endpoint's own pages: what is opened here is opened by the operating
            // system, and the endpoint was named by a window.
            openExternal: signInPageOpener(authUrl, (url) => shell.openExternal(url)),
        });
        this.app.logger.info("[Vcs] Browser sign-in", authUrl, outcome.ok ? "accepted" : outcome.reason);
        if (!outcome.ok) return outcome;
        const now = Date.now();
        for (const [token, held] of this.pendingRefresh) {
            if (now - held.at > PENDING_REFRESH_MS) this.pendingRefresh.delete(token);
        }
        this.pendingRefresh.set(outcome.token, { refreshToken: outcome.refreshToken, at: now });
        return { ok: true, token: outcome.token };
    }

    /**
     * The device sign-in under way, if one is: the wait for its approval, and whose it is.
     *
     * ⚠ **It belongs to the window that began it.** What collecting it answers with is the
     * account's token, and the channels that reach here are answered to every window that adds
     * servers - a workspace, which renders what its project supplies, among them. So the window is
     * recorded when the sign-in begins, and collecting it, cancelling it and beginning another are
     * each held to that window. Kept by the window object, as the trust requests are
     * (`authorityTrustRequests.ts`): an identity nothing a window says can stand in for.
     */
    private deviceSignIn: {
        owner: DeviceSignInWindow;
        result: Promise<ServerOAuthResult>;
        abort: AbortController;
        /** The wait is over, whichever way: approved, refused, run out or given up. */
        answered: boolean;
    } | null = null;

    /**
     * Begin a device sign-in: answers the code to show as soon as the server has given one, and
     * keeps polling for the approval in the background until {@link finishDeviceSignIn} collects it.
     *
     * A window beginning another abandons its own one before. A window beginning one while
     * another window's is still waiting to be approved is refused: taking the place would end a
     * sign-in somebody is in the middle of, from a window that had no part in it. A place whose
     * sign-in has been answered, or whose window has gone, is free.
     *
     * @throws VcsDeviceSignInElsewhereError while another window's sign-in is waiting.
     */
    public async startDeviceSignIn(authUrl: string, startedBy: DeviceSignInWindow): Promise<VcsDeviceSignInStart> {
        const before = this.deviceSignIn;
        if (before !== null && before.owner !== startedBy && !before.answered && !windowHasGone(before.owner)) {
            throw new VcsDeviceSignInElsewhereError();
        }
        before?.abort.abort();
        const abort = new AbortController();
        let shown: (code: ServerDeviceCode) => void = () => undefined;
        const code = new Promise<ServerDeviceCode>(resolve => (shown = resolve));
        const result = signInWithDevice({
            authUrl,
            deviceName: `${os.hostname().replace(/\.local$/, "")}`,
            userDataDir: this.app.getUserDataDir(),
            // Held to the endpoint's own pages: the address the device flow opens is one the server
            // chose, and anything but a page of that server is refused before the system sees it.
            openExternal: signInPageOpener(authUrl, (url) => shell.openExternal(url)),
            signal: abort.signal,
            onCode: (value) => shown(value),
        });
        const begun = { owner: startedBy, result, abort, answered: false };
        const answered = (): void => {
            begun.answered = true;
        };
        result.then(answered, answered);
        this.deviceSignIn = begun;
        const first = await Promise.race([code, result]);
        if ("userCode" in first) return { ok: true, ...first };
        if (this.deviceSignIn === begun) this.deviceSignIn = null;
        return first.ok ? { ok: false, reason: "unknown" } : first;
    }

    /**
     * Wait for the device sign-in {@link startDeviceSignIn} began, and answer as a browser sign-in does.
     *
     * Only for the window that began it. Any other window is answered at once and exactly as when
     * nothing is under way, so asking neither collects the token nor says that somebody is signing
     * in.
     */
    public async finishDeviceSignIn(askedBy: DeviceSignInWindow): Promise<VcsBrowserSignInOutcome> {
        const pending = this.deviceSignIn;
        if (pending === null || pending.owner !== askedBy) return { ok: false, reason: "unknown" };
        const outcome = await pending.result;
        if (this.deviceSignIn === pending) this.deviceSignIn = null;
        this.app.logger.info("[Vcs] Device sign-in", outcome.ok ? "accepted" : outcome.reason);
        if (!outcome.ok) return outcome;
        this.pendingRefresh.set(outcome.token, { refreshToken: outcome.refreshToken, at: Date.now() });
        return { ok: true, token: outcome.token };
    }

    /**
     * Stop waiting for a device sign-in the person gave up on.
     *
     * Only the window that began it gives it up; from any other window this does nothing, as it
     * does when nothing is under way.
     */
    public cancelDeviceSignIn(askedBy: DeviceSignInWindow): void {
        this.endDeviceSignInOf(askedBy);
    }

    /**
     * A window has closed, or has given its sign-in up: the one it began stops waiting and the
     * place is free. Nothing happens for a window that began none.
     */
    public endDeviceSignInOf(window: DeviceSignInWindow): void {
        const pending = this.deviceSignIn;
        if (pending === null || pending.owner !== window) return;
        pending.abort.abort();
        this.deviceSignIn = null;
    }

    /**
     * Hand the waiting browser sign-in the address its browser was sent back to, for when
     * that redirect never reached Studio. See `completeBrowserSignIn` in `serverOAuth.ts`.
     */
    public completeBrowserSignIn(callbackUrl: string): VcsBrowserCallbackOutcome {
        const outcome = completeBrowserSignIn(callbackUrl);
        this.app.logger.info("[Vcs] Browser sign-in callback by hand", outcome);
        return outcome;
    }

    /**
     * Renew every browser sign-in whose token is near its end.
     *
     * The refresh token is spent by the call, so the new pair is sealed before anything
     * else happens. A server that refuses has signed this device out — from its console,
     * or by revoking the account's tokens — and the refresh token is dropped: the next
     * thing that needs the server asks the person to sign in again, as it would have.
     */
    public async renewServerTokens(now: number = Date.now()): Promise<void> {
        const state = this.app.getGlobalState();
        for (const session of this.storedServerSessions()) {
            if (recallServerRefreshToken(state, session.remoteOrigin) === null) continue;
            const token = recallServerToken(state, session.remoteOrigin);
            // A refresh token names nothing, so it is held to what the token it renews names: it
            // is the longer-lived of the two, and it goes to the same address.
            if (token !== null && !keptTokenIsFor(token, session.authUrl)) {
                this.warnTokenAddress(session);
                continue;
            }
            const expires = token === null ? null : tokenExpiry(token);
            if (expires !== null && expires - now > RENEW_BEFORE_MS) continue;
            await this.renewServerSession(session);
        }
    }

    /**
     * Renew the sign-in a call is about to use, when its token has already ended.
     *
     * {@link renewServerTokens} runs a little after start and then every few hours, which leaves
     * one moment uncovered: Studio opened after the token ran out, and something asked the server
     * before the first pass had its turn. A server that ends a version-control session when the
     * sign-in behind it ends answers that call with a refusal, to somebody whose sign-in was a
     * renewal away from working. The call is what notices, so the call renews.
     *
     * Only what can be told for certain: a token whose end cannot be read is left to the pass, and
     * a sign-in with no refresh token (one made with a password) has nothing to renew with. Nothing
     * here fails the call - whatever the renewal could not do, the call goes on and gives its own
     * answer, which is the one there was before this existed.
     */
    private async renewLapsedSignIn(signedIn: VcsServerSession | null, now: number = Date.now()): Promise<void> {
        if (signedIn === null) return;
        const state = this.app.getGlobalState();
        const token = recallServerToken(state, signedIn.remoteOrigin);
        const expires = token === null ? null : tokenExpiry(token);
        if (expires === null || expires - now > LAPSED_WITHIN_MS) return;
        if (recallServerRefreshToken(state, signedIn.remoteOrigin) === null) return;
        // Read again for the reason presentStoredToken reads it again: a sign-in replaced by
        // another account since the caller looked is not the one the caller meant.
        const session = this.storedServerSession(signedIn.remoteOrigin);
        if (session === null || session.account.userId !== signedIn.account.userId) return;
        await this.renewServerSession(session).catch(() => false);
    }

    /** Renewals under way, by sign-in: see {@link signInKey}. */
    private readonly renewing = new Map<string, Promise<boolean>>();

    /**
     * Renew one sign-in, once however many ask.
     *
     * A refresh token is spent by its first use. Two renewals started together would present the
     * same one, and a server takes the second as a refresh token that has leaked: it refuses, and
     * may end the sign-in it belongs to. Whoever asks while one is under way waits for that one.
     *
     * ⚠ **Shared by sign-in, not by server.** A server signed in to again as somebody else while a
     * renewal is out is a different sign-in under the same name, and a call made with it must not
     * be handed the first account's renewal as its own.
     */
    private renewServerSession(session: VcsServerSession): Promise<boolean> {
        const key = signInKey(session);
        const underWay = this.renewing.get(key);
        if (underWay !== undefined) return underWay;
        const started = this.renewServerSessionOnce(session).finally(() => {
            if (this.renewing.get(key) === started) this.renewing.delete(key);
        });
        this.renewing.set(key, started);
        return started;
    }

    /**
     * Whether what is kept for a server is still the sign-in a renewal is for: the same account at
     * the same address, holding this refresh token (or, with none named, any).
     *
     * A renewal asks twice, either side of the request. The record is Studio's own and changes
     * under a request that is out: the server is taken off the machine (`forgetServer`), or signed
     * in to again (`addServer`) - as somebody else, or as the same person with a newer refresh
     * token. What a renewal brings back belongs to the sign-in it set out from and to no other.
     */
    private isStillSignedInAs(session: VcsServerSession, refreshToken?: string): boolean {
        const stored = this.storedServerSession(session.remoteOrigin);
        if (stored === null || signInKey(stored) !== signInKey(session)) return false;
        return refreshToken === undefined
            || recallServerRefreshToken(this.app.getGlobalState(), session.remoteOrigin) === refreshToken;
    }

    /** True when the sign-in has a new token. */
    private async renewServerSessionOnce(session: VcsServerSession): Promise<boolean> {
        const state = this.app.getGlobalState();
        // Before anything is sent: the refresh token kept under this server's name is presented to
        // `session.authUrl`, so the record has to be the one that address came from. A caller that
        // looked a while ago may be holding the sign-in that was there before.
        if (!this.isStillSignedInAs(session)) return false;
        // A refresh token names nothing, so it is held to what the token it renews names, whoever
        // asks for the renewal - the pass, or a call that found its token ended. Asked here, where
        // the refresh token is sent from, so that no way of reaching this skips it.
        const kept = recallServerToken(state, session.remoteOrigin);
        if (kept !== null && !keptTokenIsFor(kept, session.authUrl)) {
            this.warnTokenAddress(session);
            return false;
        }
        const refreshToken = recallServerRefreshToken(state, session.remoteOrigin);
        if (refreshToken === null) return false;
        const renewed = await refreshWithServer({
            authUrl: session.authUrl,
            refreshToken,
            userDataDir: this.app.getUserDataDir(),
        });
        // And again now that the answer is here, before anything is written or dropped on the
        // strength of it. Otherwise the answer is let go: its tokens are for a sign-in this
        // machine no longer holds, and a refusal says nothing about the one it holds now.
        if (!this.isStillSignedInAs(session, refreshToken)) {
            this.app.logger.info(
                "[Vcs] Let go of a renewal for", session.remoteOrigin,
                "- the sign-in it was for was removed or replaced while it was out",
            );
            return false;
        }
        if (!renewed.ok) {
            if (renewed.reason === "refused") {
                forgetServerRefreshToken(state, session.remoteOrigin);
                this.app.logger.warn("[Vcs] The sign-in to", session.remoteOrigin, "was ended by the server");
            } else {
                // Kept, and tried again on the next round. Said all the same: a renewal that
                // fails without a word is a sign-in that lapses with nothing in the log to
                // say it was ever attempted.
                this.app.logger.warn(
                    "[Vcs] Could not renew the sign-in to", session.remoteOrigin,
                    `(${renewed.reason}); trying again later`,
                );
            }
            return false;
        }
        rememberServerRefreshToken(state, session.remoteOrigin, renewed.refreshToken);
        rememberServerToken(state, session.remoteOrigin, renewed.token);
        this.app.logger.info("[Vcs] Renewed the sign-in to", session.remoteOrigin);
        this.onServerToken?.(session.remoteOrigin);
        // The version-control backend holds a copy of its own; hand it the new one.
        await this.presentStoredToken(session).catch(() => false);
        return true;
    }

    /**
     * What it takes to ask a server anything: where it is, and the token for it.
     *
     * Null covers both halves of `no-token`, which are one answer to a reader: a server
     * this installation has no record of, and one whose token cannot be produced on this
     * machine. Neither is a signed-out session - the repositories still open and still
     * push - so the sentence for it says to add the server again rather than to sign in.
     */
    private serverCredentials(
        remoteOrigin: string,
    ): { authUrl: string; token: string; userDataDir: string } | null {
        const session = this.storedServerSession(remoteOrigin);
        if (!session) return null;
        const token = this.keptToken(session);
        if (token === null) return null;
        return { authUrl: session.authUrl, token, userDataDir: this.app.getUserDataDir() };
    }

    /**
     * Put a project that already exists on to a server: register it, connect it, send it.
     *
     * **This is the act, and doing any two thirds of it is a state an author cannot read
     * their way out of.** Registering alone leaves a row on the server with nothing behind
     * it. Connecting alone leaves a project that pushes and cannot be cloned, which is what
     * {@link setRemote} exists to prevent. Sending without either is refused by the server,
     * because nothing on it reaches a repository that is not one of its projects.
     *
     * The order is forced and each step is the precondition of the next:
     *
     *  1. **Register**, carrying THIS repository's id. The server records the row under
     *     that id and asks `loreserver` for nothing - the repository exists here, and the
     *     copy that fills it is the one step 3 pushes. Nothing local has changed yet, so a
     *     refusal here leaves the project exactly as it was.
     *  2. **Connect**, which is {@link setRemote} unchanged: it writes the address and
     *     registers the repository with `loreserver`, and rolls the address back itself if
     *     that fails. The registration in step 1 is what makes it succeed - `loreserver`
     *     announces the repository to the server, and a server with no row for it answers
     *     that it is not a project of its own.
     *  3. **Send**, which is {@link push} unchanged.
     *
     * **A failure in step 3 keeps the address.** By then the project IS on the server and
     * IS registered, and neither can be undone from here; taking the address away would
     * unpublish nothing, hide Send and Get, and be put straight back by the next attempt.
     * What the author needs at that point is the backend's own sentence about why the send
     * did not go, which is what they get.
     *
     * **The repository id is read off `.lore/id` and never out of the store.** Lore's lock
     * is exclusive and blocking, so opening a repository another process holds does not
     * fail - it never returns, and takes every later call with it. See `localRepositories.ts`.
     *
     * A project the server already holds is connected and not registered again, which is
     * the second machine joining a project that is already published.
     *
     * ⚠ **Two questions, and asking only the first is how this shipped broken.** "Is this
     * repository already here" is answered by the repository id, which is what a clone -
     * or a copied project folder - carries. "Is this NAME free" is a different question
     * about a different thing, and the address written at the end is built from the name.
     * Answering only the first and then writing the name typed today produced a project
     * that pushed, reported `remoteBranchExists: true`, and could not be listed or cloned
     * by anybody, because the name had never been registered anywhere - measured, with the
     * row sitting on the server under the name it was first published as. See
     * {@link publishToRemote}, which cannot save it: a registration refused because the
     * SAME id is already there is swallowed as "already done", which is true of the
     * repository and false of the name.
     *
     * **Whose sign-in, and where to.** `remoteOrigin` is the caller's, and publishing ends by
     * rewriting the project's own `.lore/config.toml` to point at it - every later send and get
     * goes wherever that says. So it is bounded two ways. It has to be a server this installation
     * holds a sign-in for, which the credential check below already required. And the project has
     * to use that sign-in: from a project's own window that is the author's answer to the sign-in
     * question, asked here if it has not been given (and asked again if it was no - choosing a
     * server to put the project on is asking again); from a window with no project, which is the
     * launcher making a project for the server the author picked, it is `newProject`, and it is
     * only good for a project that has no server yet. Neither path can move a project that is
     * already connected somewhere without the author saying so in a window of Studio's own.
     */
    public async publishProject(
        projectPath: string,
        remoteOrigin: string,
        name: string,
        options: {
            /**
             * The caller is the launcher's server tab publishing a project the wizard has just made
             * for this server. The act is the author's choice of server and account, so the project
             * uses that sign-in from here on - which is why it is refused for a project that is
             * already connected to a server.
             */
            newProject?: boolean;
        } = {},
    ): Promise<VcsPublishOutcome> {
        const root = projectRoot(projectPath);
        this.refuseDistrustedServerUse(root);
        const repositoryId = readRepositoryId(root);
        if (repositoryId === undefined) {
            throw new Error(`${root} is not under version control, so there is nothing to publish`);
        }

        // The guard, not the transport: the list and the registration go over the session
        // now, but this still answers "can this installation reach that server at all" -
        // no stored record, or no token to be read - before anything is attempted, so a
        // machine that cannot ask says so rather than opening a socket to find out.
        if (this.serverCredentials(remoteOrigin) === null) {
            return { ok: false, problem: { kind: "no-token" } };
        }

        if (options.newProject) {
            if (await this.getRemote(root) !== null) {
                throw new Error(
                    `${root} is already connected to a server. Choose another server for it from its own window.`,
                );
            }
            const held = this.storedServerSession(remoteOrigin);
            if (held === null) return { ok: false, problem: { kind: "no-token" } };
            this.recordSessionUse(root, remoteOrigin, held.account.userId);
        } else if (await this.settleSessionUse(root, remoteOrigin, "explicit") === null) {
            return { ok: false, problem: { kind: "declined" } };
        }
        const call = this.teamSessionCall;
        if (call === undefined) {
            throw new Error("Publishing needs a Team session, which this manager was not given");
        }

        // Asked rather than assumed, and it is the same question the launcher's list
        // answers: a project already on this server is one somebody has published, and
        // registering it a second time is refused by the server anyway.
        const held = await listServerProjectsOverSession(call, remoteOrigin);
        if (!held.ok) return held;
        // **Lineage, which is what the repository id is.** Two copies of one project - a clone,
        // or a folder somebody duplicated to start a variant - carry the same id, so a row with
        // this id IS this project on this server, whatever it happens to be called there.
        const lineage = held.projects.find((project) => project.id.toLowerCase() === repositoryId);

        if (lineage) {
            // The operator's rule, where they have stated one, and it is asked BEFORE anything
            // is written: a refusal that had already left an address behind would be a refusal
            // the author has to undo.
            if (lineage.name !== name && this.publishLineageRule(remoteOrigin) === "refuse") {
                this.app.logger.info(
                    "[Vcs] Refused to publish", root, "as", name,
                    "- already on", remoteOrigin, "as", lineage.name, "and that server says one name",
                );
                return { ok: false, problem: { kind: "already-published", name: lineage.name } };
            }
            // Connected under the name the server already holds it as, never the one typed
            // today. The address is what a collaborator clones by, and only that name resolves.
            // What this leaves is two histories of one project on one server, which is exactly
            // what Send and Get are for: whether this machine's versions belong on top of what
            // is there is a question asked with the state in front of the author, and the answer
            // to a divergence is a merge they settle rather than a second registration.
            await this.setRemote(projectPath, `${remoteOrigin}/${lineage.name}`);
            if (lineage.name !== name) {
                this.app.logger.info(
                    "[Vcs] Connected", root, "to", remoteOrigin, "as", lineage.name,
                    "- already registered under that name, not", name,
                );
                return { ok: true, connectedAs: lineage.name };
            }
            return { ok: true };
        }

        // **Not from a project's window.** A local project becomes a team project on the Team side,
        // from an exported project package; publishing from the workspace only connects a project
        // to the copy a server already holds (above). The launcher's new team project, made for
        // this server and sent straight away, is the one caller still allowed to register.
        if (!options.newProject) {
            this.app.logger.info("[Vcs] Refused to publish", root, "to", remoteOrigin, "- not on that server, and not a new team project");
            return { ok: false, problem: { kind: "package-required" } };
        }

        // A different project already answering to this name. Refused rather than published
        // through: registering here would put a second repository at an address somebody
        // else's project is cloned by, and the server is the one that decides which of them
        // a clone gets. Nothing has been written at this point - the address included.
        if (held.projects.some((project) => project.name.toLowerCase() === name.toLowerCase())) {
            this.app.logger.info("[Vcs] Refused to publish", root, "as", name, "- taken on", remoteOrigin);
            return { ok: false, problem: { kind: "name-taken" } };
        }

        // `clientId` is the repository id: it is stable and unique to this publish, so a
        // create retried after a dropped session is the same write to the server rather
        // than a second project under the same repository.
        const registered = await createServerProjectOverSession(call, remoteOrigin, {
            name,
            repositoryId,
            clientId: repositoryId,
        });
        if (!registered.ok) return registered;
        this.app.logger.info("[Vcs] Registered", registered.project.name, "on", remoteOrigin, repositoryId);

        await this.setRemote(projectPath, `${remoteOrigin}/${name}`);
        await this.push(projectPath);
        this.app.logger.info("[Vcs] Published", root, "to", remoteOrigin, "as", name);
        return { ok: true };
    }

    /**
     * Put a project that was made for this machine alone on a server, from outside it.
     *
     * What {@link publishProject} sends is the project's history, so what is on disk has to be in
     * it first: a project under no version control is put under it, and one with changes no version
     * holds has them recorded. Nothing of that is done for a server this installation cannot reach
     * or for a project that already has one, both of which `publishProject` would refuse after it.
     *
     * Named after its app id, as a project the wizard makes for a server is.
     */
    public async publishLocalProject(projectPath: string, remoteOrigin: string): Promise<VcsPublishOutcome> {
        const root = projectRoot(projectPath);
        this.refuseDistrustedServerUse(root);
        if (this.serverCredentials(remoteOrigin) === null) {
            return { ok: false, problem: { kind: "no-token" } };
        }
        const name = (await readProjectConfigFromDir(root))?.identifier?.trim() ?? "";
        if (name === "") throw new Error(`${root} has no app id to publish it under`);
        if (readRepositoryId(root) === undefined) {
            await this.initRepository(projectPath);
        } else {
            if (await this.getRemote(root) !== null) {
                throw new Error(`${root} is already connected to a server`);
            }
            try {
                await this.commitWithKind(projectPath, "commit", DEFAULT_COMMIT_MESSAGE, {});
            } catch (error) {
                if (!isNothingToCommit(error)) throw error;
            }
        }
        return this.publishProject(root, remoteOrigin, name, { newProject: true });
    }

    /**
     * What one server says to do with a repository it already holds.
     *
     * Read off the session this installation stored when it last asked that server about
     * itself, rather than by asking now: publishing already knows which server it is talking
     * to, and a probe here would put a network call in front of a decision the last one
     * answered. A server that has never said - one older than the rule, or one added before
     * Studio kept it - is `merge`, which is both the safe assumption and what every
     * deployment behaved like before there was anything to say.
     */
    private publishLineageRule(remoteOrigin: string): "merge" | "refuse" {
        return this.storedServerSession(remoteOrigin)?.policy?.publishLineage
            ?? DEFAULT_PUBLISH_LINEAGE_RULE;
    }

    /** Every session this installation has recorded, in the order they were written. */
    private storedServerSessions(): VcsServerSession[] {
        const stored = this.app.getGlobalState().get("versionControl.serverSessions");
        return Array.isArray(stored) ? (stored as VcsServerSession[]) : [];
    }

    /** The stored record for this project's server, once the backend has confirmed it exists. */
    private async confirmStoredSession(
        backend: VcsBackend,
        session: VcsSession,
        stored: VcsServerSession,
    ): Promise<VcsServerSession | null> {
        const live = await backend.readServerSessions(session.globals).catch(() => null);
        // A read that failed says nothing about whether the session exists, so the record
        // stands. Only an answer that came back and did not contain it is evidence.
        if (!live) return stored;
        const present = live.some(
            (entry) => entry.userId === stored.account.userId && entry.authUrl === stored.authUrl,
        );
        if (present) return stored;

        // The backend has lost it, and Studio still holds the token it was signed in with: hand
        // that over again before concluding anything. This is the state the backend's store is in
        // after moving (see `loreAuthStore.ts`) or after another tool cleared it, and dropping
        // the record there would sign the author out of a server that would still accept them.
        // It reaches the server, which nothing else here does - but only on this path, once.
        if (await this.presentStoredToken(stored).catch(() => false)) return stored;

        this.writeStoredServerSessions(
            this.storedServerSessions().filter((other) => other.remoteOrigin !== stored.remoteOrigin),
        );
        this.app.logger.info("[Vcs] The stored sign-in for", stored.remoteOrigin, "is no longer held by the backend");
        return null;
    }

    /**
     * Where this branch stands against its server.
     *
     * **The one read in this class that goes online**, because the five fields it answers
     * are all false under offline globals - indistinguishable from "there is no server".
     *
     * Costs up to ~2 s when nothing answers, and reports that as `remoteAvailable: false`
     * rather than throwing: an unreachable server is information the panel has to draw,
     * not an error. Only ever called because the author asked - never on project open,
     * never on a timer.
     */
    public async getSyncState(projectPath: string): Promise<VcsSyncState> {
        await this.prepareServerRequest(projectPath);
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            const signedIn = this.projectServerSession(session.root, session.remoteOrigin);
            const state = await this.withServerSession(signedIn, () => backend.readSyncState({
                ...session.globals,
                offline: false,
                identity: this.onlineIdentity(signedIn),
            }), session.remoteOrigin);
            return session.remoteOrigin ? this.tellRefusalApart(state, session.remoteOrigin) : state;
        });
    }

    /**
     * A status that says the server is unavailable, checked against whether its port answers.
     *
     * The backend reports an account the server turned away the same way as a server that is not
     * there (see `portAnswers.ts`), and the two ask different things of the author. Where the port
     * accepts a connection, the server is there and the answer was about the account, so the state
     * is reported as reachable and unauthorized.
     */
    private async tellRefusalApart(state: VcsSyncState, remoteOrigin: string): Promise<VcsSyncState> {
        if (state.remoteAvailable) return state;
        if (!(await this.dataPortAnswers(remoteOrigin))) return state;
        return { ...state, remoteAvailable: true, remoteAuthorized: false };
    }

    /**
     * What every request to a project's own server does before it starts: refuse an untrusted
     * project, and put the sign-in question to one that has never answered it.
     *
     * Outside the project's queue, for the reason {@link settleSessionUse} gives. The request then
     * reads the recorded answer inside the queue, so a server address changed in between is simply
     * read afresh: the answer is looked up for whatever the project names by then.
     */
    private async prepareServerRequest(projectPath: string): Promise<void> {
        this.refuseDistrustedServerUse(projectPath);
        await this.settleSessionUse(projectPath, await this.remoteOriginOf(projectPath), "first-use");
    }

    /**
     * Send this branch's revisions to the server.
     *
     * Refused by the backend when the branch has diverged, with a sentence that names the
     * remedy (`Branch has diverged, sync to merge remote changes`). **That one is renamed
     * rather than passed through** ({@link VcsBranchDivergedError}): the remedy is right,
     * but it arrived as English carrying the internal verb that failed, in front of an
     * author whose interface is not in English. Every other refusal still passes through -
     * see `remote.ts`.
     *
     * Nothing is written locally, so a failure leaves the project exactly as it was.
     */
    public async push(projectPath: string): Promise<VcsPushResult> {
        await this.prepareServerRequest(projectPath);
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            const signedIn = this.projectServerSession(session.root, session.remoteOrigin);
            const result = await this.withServerSession(signedIn, () => backend.pushToRemote({
                ...session.globals,
                offline: false,
                // The account id, not the author's name - see `onlineIdentity`.
                identity: this.onlineIdentity(signedIn),
            }), session.remoteOrigin).catch((error: unknown) => {
                if (isDivergedBranch(error)) {
                    throw new VcsBranchDivergedError(error instanceof Error ? error.message : String(error));
                }
                throw error;
            });
            this.app.logger.info(
                "[Vcs] Pushed", session.root, result.branch,
                result.alreadyPushed ? "(already up to date)" : "",
            );
            return result;
        });
    }

    /**
     * Bring the server's revisions down into the working tree.
     *
     * **This writes the author's files**, which puts it in the same category as a restore
     * and gives it the same two obligations:
     *
     *  - the renderer's pending saves are flushed FIRST and inside the lock, or a
     *    debounced auto-save lands on top of what was just synced;
     *  - the caller must re-read every document afterwards. The bytes under the editors
     *    are no longer the ones they were read from, and an editor that saves before
     *    re-reading writes the pre-sync version straight back over it.
     *
     * **A dirty working tree is refused before anything is fetched.** Syncing a diverged
     * branch merges automatically (measured), and a merge is only safe to accept when
     * there is nothing uncommitted underneath it for the merge to land on. The refusal
     * names the remedy, which is to submit a version first.
     */
    public async sync(projectPath: string): Promise<VcsSyncResult> {
        await this.prepareServerRequest(projectPath);
        return this.serialize(projectPath, async () => {
            if (this.flushPendingSaves) {
                await this.flushPendingSaves(projectPath).catch((error) => {
                    this.app.logger.warn("[Vcs] Could not flush pending saves before syncing", error);
                });
            }

            const { session, backend } = await this.sessionFor(projectPath);
            // The account id rather than the author's name, because the fetch below is what the
            // backend looks a signed-in session up for.
            const signedIn = this.projectServerSession(session.root, session.remoteOrigin);
            const globals = { ...session.globals, identity: this.onlineIdentity(signedIn) };

            // Offline and non-scanning, so establishing the precondition costs neither a
            // socket nor the staged-state side effect a scan would have (§4.17). This
            // reports what is STAGED, which is what an uncommitted change looks like once
            // anything has staged it - and a commit is what clears it.
            const pending = await backend.getStatus(globals);
            if (!pending.clean) {
                throw new VcsUncommittedChangesError();
            }

            const { automaticMerge, ...synced } = await this.withServerSession(
                signedIn,
                () => backend.syncFromRemote({ ...globals, offline: false }),
                session.remoteOrigin,
            );

            // A merge that settled every file is committed inside the call above, under the
            // identity that call connected with - the account id while a sign-in is in force. It
            // is given the name every other commit on this project records before anything can
            // send it (§4.39). A failure here is logged rather than thrown: the tree is already
            // written, and a sync reported as failed skips the re-read the renderer owes it, so
            // the next save would put the pre-sync documents back over the merge.
            if (automaticMerge !== undefined) {
                const author = this.resolveIdentity(undefined, signedIn);
                if (author !== globals.identity) {
                    await backend.attributeAutomaticMerge({ ...session.globals, identity: author }, automaticMerge)
                        .catch((error: unknown) => {
                            this.app.logger.warn("[Vcs] Could not record the merge a sync made under the author's name", error);
                        });
                }
            }
            const result = await this.settleSelfMergingConflicts(backend, session, signedIn, synced);
            this.app.logger.info(
                "[Vcs] Synced", session.root,
                `${result.filesChanged} file(s), ${result.revisionsReceived} revision(s)`,
                result.conflicts.length ? `CONFLICTS: ${result.conflicts.join(", ")}` : "",
            );
            return result;
        });
    }

    /**
     * After a sync that stopped on conflicts: settle what merges by itself, and close the merge when
     * that was everything.
     *
     * The backend's merge is line by line, so it leaves a file conflicted that the file's own format
     * merges with nothing to ask - above all the story library and a story's `meta.updatedAt`, which
     * every save stamps and which therefore conflict on every divergent edit of a story, over nothing
     * anybody typed. Those are settled on the spot (`settleSelfMergingConflicts`), which is what the
     * backend would have done with them had it known the format, so the author is handed only what
     * somebody has to decide - and a merge where that is nothing is recorded here, exactly as a merge
     * the backend settles itself is recorded inside the sync. Recorded under the name every other
     * commit on the project records, on the offline globals (§4.29), and unlabelled like any merge.
     *
     * A failure here is logged rather than thrown, for the attribution's reason above: the sync has
     * already written the tree, and the conflicts still standing are answered from the repository -
     * the same list the renderer asks for next - so nothing reports a file as settled that is not.
     */
    private async settleSelfMergingConflicts(
        backend: VcsBackend,
        session: VcsSession,
        signedIn: VcsServerSession | null,
        synced: VcsSyncResult,
    ): Promise<VcsSyncResult> {
        // `*` is the backend reporting a conflict without naming it; there is nothing to settle by name.
        if (synced.conflicts.length === 0 || synced.conflicts.includes("*")) {
            return synced;
        }
        const globals = { ...session.globals, identity: this.resolveIdentity(undefined, signedIn) };
        try {
            const settled = await backend.settleSelfMergingConflicts(globals, session.root, synced.conflicts);
            if (settled.length === 0) {
                return synced;
            }
            const remaining = (await backend.readMergeState(globals, session.root)).conflicts;
            this.app.logger.info(
                "[Vcs] Settled", `${settled.length} conflicted document(s) that merge by themselves;`,
                `${remaining.length} left`,
            );
            if (remaining.length > 0) {
                return { ...synced, conflicts: remaining };
            }
            const revision = await backend.commitWorkingTree(globals, { message: DEFAULT_MERGE_MESSAGE, kind: "commit" });
            this.app.logger.info("[Vcs] Recorded a merge with nothing left to decide", revision.revision);
            return { ...synced, conflicts: [] };
        } catch (error) {
            this.app.logger.warn("[Vcs] Could not settle the conflicts that merge by themselves", error);
            const state = await backend.readMergeState(globals, session.root).catch(() => null);
            return state ? { ...synced, conflicts: state.conflicts } : synced;
        }
    }

    // -- merge ----------------------------------------------------------------

    /**
     * Whether this project is in the middle of a merge, and which paths are still open.
     *
     * **Ask this on opening a project, not only after a sync.** A merge is repository state
     * and outlives the process that started it: the author can close the window on a
     * conflicted sync and reopen it tomorrow, and nothing in this class remembers. The
     * answer is reconstructed from the repository and from what the merge left on disk -
     * see `merge.ts` for exactly which signals, and for the one that is not an inference.
     *
     * A pure read on the offline globals: no socket, and `scan: false`, so it is not the
     * kind of status call that records staged state as a side effect (§4.17).
     */
    public async getMergeState(projectPath: string): Promise<VcsMergeState> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            return backend.readMergeState(session.globals, session.root);
        });
    }

    /**
     * The three-way merge of one conflicted document, change by change - tier two.
     *
     * **A pure read of what the merge already left on disk.** The three sides are files beside the
     * conflicted one (docs §4.23), so this needs no revision graph, no base lookup and none of
     * `getMergeBase`'s single-branch blind spot (§4.30): a merge in progress has its own inputs,
     * and they are the same bytes the two sides recorded.
     *
     * **Answers rather than throws for every reason a document cannot be settled this way.** Most
     * of a repository has no spec, most specs have no `merge3` yet, and one that has one still
     * refuses to write itself back - all three are ordinary states of ordinary files, and the
     * surface has to be able to say WHICH, because "we cannot do this here" and "there is nothing
     * left to decide here" are otherwise the same blank row.
     *
     * Queued with everything else on this project so it cannot read the sidecars while a resolve
     * is replacing them.
     */
    public async getMergeDocument(projectPath: string, documentPath: string): Promise<VcsMergeDocument> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            return backend.readMergeDocument(session.root, documentPath);
        });
    }

    /**
     * Settle conflicted paths by taking one side, or by taking the working tree as it is.
     *
     * **Records nothing.** Settling a path is not committing it - the merge stays open
     * until a commit closes it, which is what lets the author decide one file, look at the
     * result, and decide the next. The caller commits when the author says so, through
     * {@link commit}, whose globals are offline - and they must stay offline: a commit made
     * through online globals on a server-registered repository cannot be read back by the
     * process that wrote it (§4.29), so the author's own resolution would be unreadable in
     * the session that made it.
     *
     * `mine` and `theirs` OVERWRITE the working tree, so the pending saves are flushed
     * first and inside the lock for the same reason a sync flushes them: a debounced
     * auto-save landing a moment later writes the author's pre-merge document back over
     * the side they just chose.
     *
     * The caller must re-read every document this touched.
     */
    public async resolveConflicts(
        projectPath: string,
        paths: readonly string[],
        choice: VcsConflictChoice,
    ): Promise<VcsMergeResolveResult> {
        return this.serialize(projectPath, async () => {
            if (this.flushPendingSaves) {
                await this.flushPendingSaves(projectPath).catch((error) => {
                    this.app.logger.warn("[Vcs] Could not flush pending saves before resolving", error);
                });
            }
            const { session, backend } = await this.sessionFor(projectPath);
            const result = await backend.resolveConflicts(session.globals, session.root, paths, choice);
            this.app.logger.info(
                "[Vcs] Resolved", session.root, `${paths.length} path(s) as ${choice};`,
                `${result.state.conflicts.length} left`,
            );
            return result;
        });
    }

    /**
     * Take one side per path, then close the merge with a commit.
     *
     * **The whole of tier one, and one operation on purpose.** Settling and recording are the
     * same queued act, because a merge left settled-but-uncommitted is a window in which anything
     * else that commits closes it: the checkpoint timer would record the author's merge under
     * "Checkpoint", labelled `checkpoint`, and their own press would then be told nothing has
     * changed. Inside one `serialize` block that cannot happen.
     *
     * The order, and why each step is where it is:
     *
     *  1. **Flush the renderer's pending saves**, first and inside the lock - the same reason a
     *     commit does it, plus the sharper one a sync has: the resolve below OVERWRITES the paths
     *     it names, so a debounced auto-save landing a moment later writes the author's pre-merge
     *     document back over the side they just chose.
     *  2. **Compose the per-change answers, then settle, one call per side.** Grouped rather than
     *     one call per path: each of these flushes the repository, and a flush waits out the store
     *     keep-alive window (§4.22), so per-path calls would cost a second each on a merge with two
     *     hundred files. A tier-two path is written first and then settled with `working-tree`,
     *     which is the only choice that can express an answer neither side wrote.
     *  3. **Commit**, through `commitWorkingTree`, which is where the remaining three obligations
     *     already live: it confirms there is something to commit with a NON-scanning status read
     *     (§4.17), writes `narraleaf.kind` BEFORE the commit rather than after (§4.21 - the
     *     metadata verb writes the staged revision, so a label set afterwards lands on the next
     *     one), and flushes before reporting success (§4.11 - an unflushed commit can be lost
     *     outright, and it is a race rather than a stable failure).
     *
     * **Committed through the session's OFFLINE globals, and that is not incidental** (§4.29).
     * A merge is an online act; the commit that closes it must not be. Measured: on a repository
     * registered with a server, a revision committed under `offline: false` cannot have its new
     * content read back by the process that wrote it - the author's freshly resolved file would be
     * unreadable in the very session that resolved it, until Studio restarted. `session.globals`
     * is offline by construction (see {@link globalsFor}); nothing here may spread `offline: false`
     * over it, and `merge.integration.test.ts` reads the bytes back through this same manager to
     * keep that true.
     *
     * No `fileStageMerge`: measured, a plain commit records a settled merge, and the merge's own
     * `~base`/`~mine`/`~theirs` files are excluded by the backend even when the whole tree is
     * staged first (§4.23), which is exactly what this commit does.
     *
     * The caller must re-read every document afterwards - every settled path was rewritten - and
     * must hold the workspace in its view for the duration, releasing before it leaves it.
     */
    public async completeMerge(
        projectPath: string,
        decisions: readonly VcsMergeDecision[],
        options: VcsCommitOptions = {},
    ): Promise<VcsMergeCompletion> {
        return this.serialize(projectPath, async () => {
            if (this.flushPendingSaves) {
                await this.flushPendingSaves(projectPath).catch((error) => {
                    this.app.logger.warn("[Vcs] Could not flush pending saves before completing a merge", error);
                });
            }

            const { session, backend } = await this.sessionFor(projectPath);
            const globals = { ...session.globals, identity: this.resolveIdentity(options.identity, this.projectServerSession(session.root, session.remoteOrigin)) };

            // **Tier two, and it is written BEFORE anything is settled and after the flush above.**
            // The composed bytes are an answer neither side wrote, so they go into the working tree
            // first and are then accepted by the plain resolve verb, which commits the working tree
            // byte for byte (§4.25). Writing them before the flush would lose them to a debounced
            // auto-save; writing them after the settle would write into a path the backend has
            // already recorded.
            const perChange = decisions.filter(isPerChangeDecision);
            // **The paths that were settled, not the paths that were asked about.** One document
            // can be stored as several files (`@shared/documents/documentSet.ts`), and settling it
            // change by change writes to every one of them - so the resolve below has to name them
            // all. Settling only the path the author clicked would leave the rest in conflict, the
            // commit would be refused naming one of them (§4.23-§4.32), and the ones that DID
            // settle would already have lost their sidecars to the failed commit's stage.
            const settled: string[] = [];
            for (const decision of perChange) {
                settled.push(...await backend.resolveDocumentChanges(session.root, decision.path, decision.changes));
            }
            if (settled.length > 0) {
                // One call for all of them, for the reason the two side groups are grouped: each
                // resolve flushes the repository and a flush waits out the keep-alive window
                // (§4.22).
                await backend.resolveConflicts(globals, session.root, [...new Set(settled)], "working-tree");
            }

            for (const choice of MERGE_SIDES) {
                const paths = decisions.filter((decision) => decision.choice === choice)
                    .map((decision) => decision.path);
                if (paths.length === 0) continue;
                await backend.resolveConflicts(globals, session.root, paths, choice);
            }

            const revision = await backend.commitWorkingTree(globals, {
                message: options.message?.trim() || DEFAULT_MERGE_MESSAGE,
                kind: "commit",
            });
            const state = await backend.readMergeState(globals, session.root);
            this.app.logger.info(
                "[Vcs] Completed merge", session.root, revision.revision,
                `${decisions.length} path(s) settled`,
                state.inProgress ? "MERGE STILL OPEN" : "",
            );
            return { revision, state };
        });
    }

    /** Put settled paths back into the unresolved state, undoing a choice. */
    public async unresolveConflicts(
        projectPath: string,
        paths: readonly string[],
    ): Promise<VcsMergeResolveResult> {
        return this.serialize(projectPath, async () => {
            const { session, backend } = await this.sessionFor(projectPath);
            return backend.unresolveConflicts(session.globals, session.root, paths);
        });
    }

    /**
     * Redo the automatic merge for these paths, discarding what is in the working tree.
     *
     * The way back from a half-edited merge result, and it throws away bytes - so the
     * pending saves are flushed first, and the caller must re-read afterwards.
     */
    public async restartConflicts(projectPath: string, paths: readonly string[]): Promise<VcsMergeState> {
        return this.serialize(projectPath, async () => {
            if (this.flushPendingSaves) {
                await this.flushPendingSaves(projectPath).catch((error) => {
                    this.app.logger.warn("[Vcs] Could not flush pending saves before restarting a merge", error);
                });
            }
            const { session, backend } = await this.sessionFor(projectPath);
            return backend.restartConflicts(session.globals, session.root, paths);
        });
    }

    /**
     * Abandon the merge and put the working tree back to what it was before it started.
     *
     * **A complete rollback, measured rather than assumed** (§4.27): every file back to its
     * pre-merge content, the merge inputs deleted, the status header where it was. That
     * measurement is the only reason this is offered at all - a cancel that left a
     * half-merged tree would be worse than no cancel.
     *
     * It writes the author's files, so it carries a restore's obligations: pending saves
     * flushed first and inside the lock, and every document re-read once it resolves.
     */
    public async abortMerge(projectPath: string): Promise<VcsMergeState> {
        return this.serialize(projectPath, async () => {
            if (this.flushPendingSaves) {
                await this.flushPendingSaves(projectPath).catch((error) => {
                    this.app.logger.warn("[Vcs] Could not flush pending saves before abandoning a merge", error);
                });
            }
            const { session, backend } = await this.sessionFor(projectPath);
            const state = await backend.abortMerge(session.globals, session.root);
            this.app.logger.info("[Vcs] Abandoned the merge", session.root);
            return state;
        });
    }

    /**
     * Copy a repository from a server into a local directory.
     *
     * Takes no project session and cannot: there is no repository here until this
     * finishes. It works on bare globals for the same reason {@link initRepository} does,
     * and like that method it releases the repository afterwards - the backend keeps it
     * open otherwise, and on Windows that is a folder the author cannot move or delete.
     *
     * The destination must be empty. That guard is in `remote.ts` because the backend
     * has none: it writes the working tree into whatever it is pointed at.
     */
    public async cloneRepository(
        repositoryUrl: string,
        destination: string,
        options: {
            onProgress?: (transferred: number, total: number) => void;
            /**
             * Make the copy with the sign-in held for that server, and let the project it becomes
             * go on using it.
             *
             * Set only where fetching a project is itself the author's choice of server and
             * account - the wizard, which has no project of its own and fetches from a server the
             * author picked. Unset, the copy is made as whatever the destination already uses,
             * which for a new folder is nothing: a clone is a new (server, project) pair, and the
             * handler decides whether the request that made it may answer for it.
             */
            useSignIn?: boolean;
        } = {},
    ): Promise<{ root: string; branch: string; fileCount: number }> {
        const root = projectRoot(destination);
        const remoteOrigin = parseVcsRemoteUrl(repositoryUrl)?.origin ?? null;
        return this.serialize(root, async () => {
            const backend = await this.requireBackend();
            const globals = this.globalsFor(root, { online: true });
            let signedIn = this.projectServerSession(root, remoteOrigin);
            let answeredHere = false;
            if (signedIn === null && options.useSignIn && remoteOrigin !== null) {
                const held = this.storedServerSession(remoteOrigin);
                if (held !== null) {
                    // Recorded before the copy, because the copy is the first request made as this
                    // project; taken back below if the copy fails and leaves nothing behind.
                    this.recordSessionUse(root, remoteOrigin, held.account.userId);
                    signedIn = held;
                    answeredHere = true;
                }
            }
            // On the trust ledger before the copy rather than after it, for the reason the package
            // import records first: a working tree that lands unrecorded would be met later as a
            // mere folder rather than as somebody else's code, and a clone carries a puppet backend
            // that Studio `import()`s as soon as anything shows a model. The destination has to be
            // empty for the clone to start, so the row cannot mark anything the author already had
            // there; a clone that fails without writing anything takes the row back below.
            const recorded = await directoryHoldsNothing(root);
            if (recorded) {
                this.app.projectTrustManager.recordArrival(root, "remote", new Date().toISOString());
            }
            let cloned: { branch: string; fileCount: number };
            try {
                cloned = await this.withServerSession(signedIn, () => backend.cloneInto(
                    {
                        ...globals,
                        // Online, so the account id where the copy is made with a sign-in.
                        identity: this.onlineIdentity(signedIn),
                    },
                    { repositoryUrl, onProgress: options.onProgress },
                ), remoteOrigin);
                this.app.logger.info("[Vcs] Cloned", repositoryUrl, "->", root, `${cloned.fileCount} file(s)`);
            } catch (error) {
                if (recorded && await directoryHoldsNothing(root)) {
                    this.app.projectTrustManager.forgetArrival(root);
                }
                if (answeredHere && remoteOrigin !== null && await directoryHoldsNothing(root)) {
                    this.app.getGlobalState().set(
                        SESSION_USES_KEY,
                        withoutSessionUse(this.sessionUses(), remoteOrigin, root),
                    );
                }
                // Logged here because nothing else does: the handler turns this into a
                // refusal the wizard prints, and a clone that failed used to leave the log
                // with no line at all - the one place somebody looks when the sentence on
                // screen is the backend's rather than Studio's.
                this.app.logger.warn(
                    "[Vcs] Could not clone", repositoryUrl, "->", root + ":",
                    error instanceof Error ? error.message : String(error),
                );
                throw error;
            } finally {
                // No session was opened here, so nothing else will let go of the
                // repository - and a half-finished clone holds it too, which is why this
                // is in the `finally`.
                await backend.releaseRepository(globals).catch((error) => {
                    this.app.logger.warn("[Vcs] Failed to release after clone", root, error);
                });
            }

            /*
             * Record the address the copy came from.
             *
             * Lore writes a `remote_url` of its own during the clone and it is the ORIGIN alone -
             * the repository name is stripped on the way in. Studio's own reader wants the whole
             * address, the one {@link setRemote} writes, so a clone that left Lore's spelling in
             * place answered `getRemote` with null: the project reads as belonging to no server,
             * `getServerSession` finds nothing to match it against, and every Send and Get after
             * it fails at `withServerSession` with `No token stored` - a sentence that blames the
             * credentials for an address that was never written down. Measured: the person who
             * joins a project could never send anything back.
             *
             * Only the address, not {@link setRemote}'s second half: this repository was just
             * cloned FROM that server, so it is registered there by construction and there is
             * nothing to register again.
             *
             * Written once the repository is released, for the reason `setRemote` closes the
             * session first - the backend reads this file when a store is opened.
             *
             * A failure here is logged rather than thrown. The clone itself worked and its files
             * are on disk; turning that into "the clone failed" would leave the author with a
             * destination folder that is no longer empty and a wizard that will not retry into it.
             * The project opens, and the server can be set from the version rail.
             */
            await backend.writeRemote(root, repositoryUrl).catch((error: unknown) => {
                this.app.logger.warn(
                    "[Vcs] Cloned", root, "but could not record its server:",
                    error instanceof Error ? error.message : String(error),
                );
            });

            await this.fetchRevisionHistory(backend, root, signedIn);
            return { root, ...cloned };
        });
    }

    /**
     * Pull the revision history's own objects down, while the network is still open.
     *
     * **A clone brings the working tree, not the history behind it.** Measured: a copy of a
     * project with four revisions answers `revisionHistory: Not found` to every LOCAL history
     * read, for ever - Studio's reads are offline by design, so the version rail tells whoever
     * joined a project that it has no versions at all, and the comparison, the merge base and
     * every "what changed" beside them have nothing to walk. One read with a socket open fetches
     * what is missing and `cache: true` keeps it, so this is a one-off repair rather than a
     * policy change: no read after it has to go online, and the six places that may open a socket
     * stay six - this is inside the clone, which is one of them.
     *
     * Best effort, and deliberately last. The clone has already landed and its files are on disk;
     * a prefetch that failed must not turn that into "the clone failed" and leave the author with
     * a destination folder a wizard will not retry into. What they get instead is exactly today's
     * behaviour, which the next online read repairs.
     */
    private async fetchRevisionHistory(
        backend: VcsBackend,
        root: string,
        signedIn: VcsServerSession | null,
    ): Promise<void> {
        const globals = {
            ...this.globalsFor(root, { online: true }),
            identity: this.onlineIdentity(signedIn),
        };
        try {
            const graph = await this.withServerSession(
                signedIn,
                () => backend.readRevisionGraph(globals),
            );
            this.app.logger.info("[Vcs] Fetched history for", root, `${graph.size} revision(s)`);
        } catch (error) {
            this.app.logger.warn(
                "[Vcs] Cloned", root, "but could not fetch its history:",
                error instanceof Error ? error.message : String(error),
            );
        } finally {
            await backend.releaseRepository(globals).catch(() => undefined);
        }
    }

    /**
     * Release the Lore session for one project. Safe to call when none exists,
     * and cheap when the backend was never loaded.
     *
     * Flushes first. Lore's mutable store is written lazily, so a session that
     * ever wrote could otherwise lose its most recent commit - the call returns a
     * revision, then a later process sees only the previous one. Harmless for the
     * current read-only surface and load-bearing the moment writes land.
     *
     * Closing also releases Lore's exclusive repository lock, which other
     * processes block on rather than fail against.
     *
     * **Serialized like every other operation, and that is not tidiness.** This used to close the
     * store the moment a window reported itself gone, without regard for work already running on
     * it - and a history read is not instant (one metadata call per revision, taken in turn). Pull
     * the handle out from under one and the read does not fail cleanly: it is left waiting on a
     * store that no longer exists, so the panel that asked stays on "Reading the version history"
     * for the rest of the session with nothing anywhere to say why. Queuing behind the in-flight
     * work costs the close a moment and makes that state unreachable.
     *
     * The session is removed from the map BEFORE the queue, deliberately: anything arriving after
     * this call must open a fresh session rather than join one that is on its way out.
     *
     * **An open still in flight is waited for and released too.** A window can close while the
     * first read of its repository is still opening one - and that session records itself while
     * this call sits in the queue, so a close that only looked once would leave it behind holding
     * the exclusive lock. What that costs is in {@link sessionFor}: the next open of the project
     * blocks on the lock, on a libuv thread pool thread, and takes the process's file reads with it.
     */
    public async closeProject(projectPath: string): Promise<void> {
        const key = projectKey(projectPath);
        const session = this.sessions.get(key);
        // Nothing open, nothing opening, and nothing QUEUED that could open one. The last of the
        // three is not padding: a read started a moment before the window closed has not reached
        // `sessionFor` yet, so both maps are still empty while a session is on its way.
        if (!session && !this.opening.has(key) && !this.operations.has(key)) return;
        this.sessions.delete(key);
        return this.serialize(projectPath, () => this.releaseOpened(key, session));
    }

    /**
     * Release `known` and whatever else the project has open or opening. Run with exclusive access.
     *
     * An open that is in flight was started outside the queue, so it settles on its own rather than
     * behind this. Awaited for its settlement, not its value: a failed open has already released
     * its own handle.
     */
    private async releaseOpened(key: string, known?: VcsSession): Promise<void> {
        const opening = this.opening.get(key);
        if (opening) await opening.catch(() => undefined);
        const late = this.sessions.get(key);
        this.sessions.delete(key);
        if (known) await this.releaseSession(known);
        if (late && late !== known) await this.releaseSession(late);
    }

    /** The teardown itself, run with exclusive access to the project - see {@link closeProject}. */
    private async releaseSession(session: VcsSession): Promise<void> {
        const backend = await requireVcsBackend().catch(() => null);
        if (!backend) return;

        try {
            await backend.flushRepository(session.globals);
        } catch (error) {
            this.app.logger.warn("[Vcs] Flush failed before close", session.root, error);
        }
        try {
            await backend.closeStore(session.globals, session.store);
        } catch (error) {
            this.app.logger.warn("[Vcs] Failed to close the store", session.root, error);
        }

        try {
            // Closing the store is not the same as letting go of the repository.
            // Lore keeps the repository open after the last call (storeKeepAlive),
            // and while it does, the directory cannot be deleted or moved and the
            // author's own `lore` CLI BLOCKS on the repository lock rather than
            // failing. Found the hard way: a test could not remove its own temp
            // directory after closing the store.
            await backend.releaseRepository(session.globals);
            this.app.logger.info("[Vcs] Closed session", session.root);
        } catch (error) {
            this.app.logger.warn("[Vcs] Failed to release the repository", session.root, error);
        }
    }

    /**
     * Release every session and stop taking new work. Awaited on the way out of the app.
     *
     * **Awaited, and that is the whole point.** Closing a store is itself three Lore calls, so
     * firing this off and quitting anyway leaves koffi work in flight while Node destroys the
     * environment underneath it - which is not a leak but a SIGABRT (see
     * {@link VcsShuttingDownError}). The latch is set first so that nothing arriving during the
     * drain - a renderer's interval checkpoint, a window closing behind us - can open a session
     * this call has already walked past.
     *
     * Three sets of keys, because a project can be in any of three states and only the first is
     * obvious. Opens in flight: quitting during one would otherwise leave the repository locked,
     * and on Windows that is a directory the author cannot move or delete. Queued operations: a
     * verb that has not reached `sessionFor` yet is in neither of the other two maps, and
     * `closeProject` waits behind it rather than racing it.
     *
     * A failure to close one project does not stop the others; the alternative is a rejected
     * `Promise.all` that abandons the sessions it had not got to yet.
     */
    public async dispose(): Promise<void> {
        this.shuttingDown = true;
        const keys = new Set([...this.sessions.keys(), ...this.opening.keys(), ...this.operations.keys()]);
        await Promise.all([...keys].map((key) => this.closeProject(key).catch((error) => {
            this.app.logger.warn("[Vcs] Failed to close a session while quitting", key, error);
        })));
    }

    /**
     * Whether anything is still talking to Lore. Read after a bounded drain to say, in the log,
     * whether the quit is about to do the one thing {@link dispose} exists to prevent.
     */
    public get busy(): boolean {
        return this.operations.size > 0 || this.opening.size > 0;
    }

    /** Exposed for diagnostics: which projects currently hold a Lore store. */
    public get openProjects(): string[] {
        return [...this.sessions.values()].map((s) => s.root);
    }
}

/**
 * Mark a project's team-documents store as a personal copy of the team project at `remote`.
 *
 * The same shape `TeamDocumentsService.detach` writes, at the same place
 * (`.nlstudio/services/team_docs.json`): the project and the agreed state the last session kept,
 * plus where it came from. A store with nothing agreed in it cannot be replayed from, so it is
 * reset rather than marked, which is what the workspace does in that case as well.
 */
async function markTeamDocumentsDetached(root: string, remote: string | null): Promise<void> {
    const file = path.join(root, ".nlstudio", "services", "team_docs.json");
    let stored: { version?: unknown; project?: unknown; state?: unknown } | null = null;
    try {
        stored = JSON.parse(await fs.readFile(file, "utf-8"));
    } catch {
        stored = null;
    }
    const project = typeof stored?.project === "string" ? stored.project : "";
    const state = stored?.state;
    const agreed = stored?.version === 1 && project !== "" && state !== null && typeof state === "object";
    const next = agreed && remote !== null
        ? { version: 1, project, state, detached: { remote } }
        : { version: 1, project: "", state: { seq: -1 } };
    if (stored === null && !agreed) return;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(next), "utf-8");
}
