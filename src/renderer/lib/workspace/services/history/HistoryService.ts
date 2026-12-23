import { getProjectWriteFreeze } from "@/lib/app/writeFreeze";
import { EventEmitter } from "../ui/EventEmitter";
import { Service } from "../Service";
import type { IHistoryService, WorkspaceContext } from "../services";
import {
    createCheckpointEntry,
    createCommandEntry,
    createSnapshotEntry,
    DEFAULT_HISTORY_LIMIT,
    HistoryStack,
    type HistoryCommandBody,
    type HistoryEntry,
    type HistoryLabel,
    type HistoryScopeId,
} from "./historyModel";
import { projectHistoryScope, searchReplaceHistoryScope } from "./historyScopes";

/**
 * The workspace's undo stacks, all of them.
 *
 * Owning them centrally buys three things the five private implementations could not:
 *
 *  - **an entry can come from anywhere.** A script import, a sidebar command, a plugin - none of
 *    them are inside the editor that owns the document, and none of them could previously leave an
 *    undo step behind (`storySceneUndoBridge` is the workaround, and this service replaces it).
 *  - **an entry says what it was.** Every entry carries a {@link HistoryLabel}, so a menu item can
 *    read "Undo delete character" instead of a bare "Undo" that may or may not do anything.
 *  - **one place knows every stack.** Reloading the working tree from disk (VCS restore, external
 *    edit) has to throw away every pre-reload snapshot, and "every" used to mean "the two the
 *    reload service happened to import".
 *
 * # Scopes
 *
 * A scope is one undo stack plus the pair of functions that read and write the state it undoes.
 * Whoever owns that state registers it; entries reference the scope **by id** and resolve those
 * functions when they run, not when they were pushed. That is what lets a stack outlive the editor
 * that made it: close a scene tab and reopen it, and Ctrl+Z still works, because the new tab
 * registers the same scope id over the stack that was already there.
 *
 * The reverse case is handled honestly rather than defensively: undo against a scope with no live
 * registration returns `false` and leaves the stack untouched. Inventing a way to apply the
 * snapshot would mean writing a document nothing is showing.
 *
 * # Freeze
 *
 * Undo is a write. While the workspace is frozen (browsing a past revision, quarantined document)
 * it is refused here, not only in the editors that remembered to wrap their handler - the refusal
 * belongs next to the stack, or the next editor to grow undo will be the one that forgets.
 */

/** What a scope's snapshots mean. Supplied by whoever owns the state the scope undoes. */
export interface HistoryScope<S = any> {
    id: HistoryScopeId;
    /** What this stack is, for surfaces that name it ("Undo in <scene>"). */
    label: HistoryLabel;
    /** The state as it stands, or null when it cannot be read right now (document not loaded). */
    capture: () => S | null;
    /**
     * Put the state back. Must not itself record history - the service suppresses that anyway.
     *
     * `from` is the side of the step being left. A snapshot that also holds state other stacks edit
     * needs it to tell what this step changed from what somebody else did since.
     */
    apply: (snapshot: S, from: S) => void;
    /** Overrides {@link DEFAULT_HISTORY_LIMIT} for this scope only. */
    limit?: number;
}

export type HistoryPushRequest = {
    label: HistoryLabel;
    mergeKey?: string;
    mergeWindowMs?: number;
};

export type HistoryCheckpointRequest = HistoryPushRequest & {
    /**
     * The state to return to, when the caller already holds it and `capture` would be too late.
     *
     * For editors that notice an edit *after* it landed by diffing the document against the copy
     * they were holding (the story motion timeline works this way). Without it such a caller would
     * checkpoint the state it is trying to undo.
     */
    before?: unknown;
};

/**
 * Whether an edit changed anything, and therefore whether it is worth an undo step.
 *
 * The default compares serializations rather than references because every scope's `capture`
 * returns a fresh clone - identity would call every no-op a change, and the author would then need
 * two Ctrl+Z to get anywhere. Scopes with a cheaper answer pass their own `equals`.
 */
function historySnapshotsEqual<S>(a: S, b: S, equals?: (a: S, b: S) => boolean): boolean {
    if (a === b) {
        return true;
    }
    if (equals) {
        return equals(a, b);
    }
    return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Why a stack changed. `record`, `undo` and `redo` are the document being edited; the rest are
 * bookkeeping on the stack itself - thrown away, trimmed to a new depth, or dropped because nothing
 * has used it for a while - and say nothing about anyone working in a document.
 */
export type HistoryChangeCause = "record" | "undo" | "redo" | "clear" | "limit" | "evict";

/** Whether a change was somebody editing the document, as opposed to the stack being tidied. */
export function isHistoryEditCause(cause: HistoryChangeCause): boolean {
    return cause === "record" || cause === "undo" || cause === "redo";
}

export type HistoryEvents = {
    /** A stack changed: pushed, merged, undone, redone, cleared, re-limited or evicted. */
    changed: { scopeId: HistoryScopeId; cause: HistoryChangeCause };
    /** The scope that a bare Ctrl+Z would act on changed. */
    activeScopeChanged: { scopeId: HistoryScopeId | null };
};

/**
 * How many stacks are kept for scopes nobody has registered any more.
 *
 * Not zero, because "close the tab and reopen it" must not lose the history - that is half the
 * point of holding stacks here. Not unbounded, because a scene snapshot is a whole scene and an
 * author who has opened forty scenes in a session should not be carrying forty times a hundred of
 * them. Least-recently-touched goes first.
 */
const RETAINED_INACTIVE_SCOPES = 8;

/**
 * Whether a stack belongs to the window rather than to an editor, and so is never evicted.
 *
 * The cap above is for stacks an editor left behind. The project's stack has no editor: nothing
 * ever registers it, so by the cap's own rule it is always "inactive", and opening and closing nine
 * scenes after deleting a character was enough to drop it - Ctrl+Z in the characters panel then had
 * nothing to take back. The Search panel's stack of replaces is the same kind of stack.
 */
function isWindowStack(scopeId: HistoryScopeId): boolean {
    return scopeId === projectHistoryScope() || scopeId === searchReplaceHistoryScope();
}

/** One stack's share of a grouped operation: a command entry of its own on that stack. */
export type HistoryGroupMember = HistoryPushRequest & {
    scopeId: HistoryScopeId;
    /** Synchronous, like everything a group step runs; see {@link HistoryService.pushGroup}. */
    undo: () => void;
    redo: () => void;
};

/** What stepping a group did, member by member. */
export type HistoryGroupStep = {
    direction: "undo" | "redo";
    /** Members whose own step was taken. */
    stepped: HistoryScopeId[];
    /**
     * Members that could not be stepped in order: newer steps sit above the member's step on its
     * stack, or the step has left that stack while its edit is still in place. Left as they were.
     */
    skipped: HistoryScopeId[];
};

type HeldGroupMember = {
    scopeId: HistoryScopeId;
    entry: HistoryEntry;
    /** Whether the member's edit is in place, whichever door last undid or redid it. */
    state: { applied: boolean };
};

/**
 * Edits an editor has already made and not yet recorded: it is waiting for a run of them to go quiet
 * before it leaves one step. See {@link HistoryService.registerOpenEdit}.
 */
export type HistoryOpenEdit = {
    /** Whether anything is waiting to be recorded. */
    isOpen(): boolean;
    /** Record it now. A no-op when nothing is waiting. */
    close(): void;
};

export class HistoryService extends Service<HistoryService> implements IHistoryService {
    private readonly scopes = new Map<HistoryScopeId, HistoryScope>();
    private readonly stacks = new Map<HistoryScopeId, HistoryStack>();
    /** Touch order for the retention cap; most recently used last. */
    private readonly touchOrder: HistoryScopeId[] = [];
    /** Stacks something still needs, by how many holders; never evicted. See {@link hold}. */
    private readonly holds = new Map<HistoryScopeId, number>();
    private readonly events = new EventEmitter<HistoryEvents>();
    private readonly openEdits = new Map<HistoryScopeId, Set<HistoryOpenEdit>>();
    private activeScopeId: HistoryScopeId | null = null;
    private defaultLimit = DEFAULT_HISTORY_LIMIT;
    /**
     * Non-zero while an entry is being applied. Edits made by `apply` must not record history of
     * their own, or one undo would push a fresh entry and the stack would never drain.
     */
    private suppressionDepth = 0;
    /**
     * Stacks whose snapshot and checkpoint entries cannot be applied right now, or null.
     *
     * A team project's documents are edited by sending operations to its server: an edit does not
     * land on this machine when it is made, so a snapshot of the document taken around it records
     * nothing, and restoring one would write behind the server's back. While a team server owns the
     * documents, the stacks of the editors it owns take only command entries - the team's own steps,
     * which carry their inverse (`teamUndo.ts`) - and what they held before is let go.
     */
    private managed: ((scopeId: HistoryScopeId) => boolean) | null = null;
    /**
     * How many command and group entries editors have recorded, for a caller that must know whether
     * the gesture it is watching recorded a step of its own (see `teamUndo.ts`). Team steps do not
     * count, or they would be told they had covered themselves.
     */
    private commandPushes = 0;
    /**
     * How deep inside the synchronous part of applying an entry this is. Unlike `suppressionDepth`,
     * which {@link withoutRecording} also raises for code that only batches its writes, this says an
     * undo or redo is running - what a layer recording a team's steps must not mistake for an edit.
     */
    private applyingDepth = 0;
    /** An asynchronous entry still running. A second undo while one is in flight is refused. */
    private pending: Promise<void> | null = null;

    protected init(_ctx: WorkspaceContext): void {}

    // === Scopes =============================================================

    /**
     * Publish a scope's readers. Returns the disposer; disposing drops the readers but **keeps the
     * stack** so a remounted editor picks its history back up - use {@link clearScope} to discard.
     */
    public registerScope<S>(scope: HistoryScope<S>): () => void {
        this.scopes.set(scope.id, scope as HistoryScope);
        const stack = this.ensureStack(scope.id);
        if (scope.limit !== undefined) {
            stack.setLimit(scope.limit);
        }
        this.touch(scope.id);
        return () => {
            if (this.scopes.get(scope.id) === (scope as HistoryScope)) {
                this.scopes.delete(scope.id);
                this.evictInactive();
            }
        };
    }

    public getScope(scopeId: HistoryScopeId): HistoryScope | undefined {
        return this.scopes.get(scopeId);
    }

    public hasScope(scopeId: HistoryScopeId): boolean {
        return this.scopes.has(scopeId);
    }

    /**
     * Say which stack a scope-less undo command acts on. Editors set this when they take focus.
     * Passing a scope that is not registered is allowed - it becomes active when it registers.
     */
    public setActiveScope(scopeId: HistoryScopeId | null): void {
        if (this.activeScopeId === scopeId) {
            return;
        }
        this.activeScopeId = scopeId;
        if (scopeId) {
            this.touch(scopeId);
        }
        this.events.emit("activeScopeChanged", { scopeId });
    }

    public getActiveScopeId(): HistoryScopeId | null {
        return this.activeScopeId;
    }

    // === Recording ==========================================================

    /**
     * Record the state as it is *now*, immediately before mutating it.
     *
     * The one-line form every editor already used (`recordHistory()` and friends): the entry's
     * "after" is whatever is live when undo runs, so nothing has to be captured a second time and
     * un-recorded edits in between are not silently dropped from the redo side.
     *
     * Returns false when there is nothing to record - no scope, or its `capture` says the document
     * is not readable yet.
     */
    public checkpoint(scopeId: HistoryScopeId, request: HistoryCheckpointRequest): boolean {
        if (this.suppressionDepth > 0) {
            return false;
        }
        const scope = this.scopes.get(scopeId);
        if (!scope) {
            return false;
        }
        const before = request.before !== undefined ? request.before : scope.capture();
        if (before === null) {
            return false;
        }
        return this.pushEntry(
            createCheckpointEntry({
                scopeId,
                label: request.label,
                before,
                mergeKey: request.mergeKey,
                now: Date.now(),
            }),
            request,
        );
    }

    /**
     * Tell the service about an editor that records a run of edits only once it has gone quiet, so
     * the run is recorded before anything else happens on that stack. An undo pressed while it was
     * still waiting used to take back the step before it and leave the run in no step at all; a step
     * pushed meanwhile would have gone under it. Returns the disposer.
     */
    public registerOpenEdit(scopeId: HistoryScopeId, edit: HistoryOpenEdit): () => void {
        const edits = this.openEdits.get(scopeId) ?? new Set<HistoryOpenEdit>();
        edits.add(edit);
        this.openEdits.set(scopeId, edits);
        return () => {
            edits.delete(edit);
        };
    }

    /** Record an edit whose end state is already known. Skipped when the two sides are equal. */
    public pushSnapshot<S>(
        scopeId: HistoryScopeId,
        request: HistoryPushRequest & { before: S; after: S; equals?: (a: S, b: S) => boolean },
    ): boolean {
        if (this.suppressionDepth > 0) {
            return false;
        }
        if (historySnapshotsEqual(request.before, request.after, request.equals)) {
            return false;
        }
        return this.pushEntry(
            createSnapshotEntry({
                scopeId,
                label: request.label,
                before: request.before,
                after: request.after,
                mergeKey: request.mergeKey,
                now: Date.now(),
            }),
            request,
        );
    }

    /**
     * Record an operation that carries its own inverse.
     *
     * For edits whose effect is not a snapshot of one document - a deletion that also moved files,
     * a rename that touched three stores. The pair must be genuinely inverse and must not record
     * history of their own; the service suppresses recording while they run, so a `redo` built out
     * of the same service calls the author used is safe.
     */
    public pushCommand(
        scopeId: HistoryScopeId,
        request: HistoryPushRequest & {
            undo: () => void | Promise<void>;
            redo: () => void | Promise<void>;
            /** Reclaim anything the entry held once it can never run again; see `HistoryEntry.dispose`. */
            dispose?: () => void;
            /** The family the entry belongs to, for {@link dropTagged}. */
            tag?: string;
            /** Take a newer entry with the same `mergeKey` into this one; see `HistoryCommandBody`. */
            fold?: HistoryCommandBody["fold"];
            /** What another entry's `fold` reads off this one. */
            payload?: unknown;
            /** A team project's own step (`teamUndo.ts`): not counted in {@link getCommandPushCount}. */
            team?: boolean;
            /** See `HistoryCommandBody.waitsOnly`. */
            waitsOnly?: boolean;
        },
    ): boolean {
        if (this.suppressionDepth > 0) {
            // The caller's work is already done and this entry will never exist, so anything it was
            // holding for a later undo is unreachable from this moment.
            request.dispose?.();
            return false;
        }
        if (!request.team) {
            this.commandPushes += 1;
        }
        return this.pushEntry(
            createCommandEntry({
                scopeId,
                label: request.label,
                undo: request.undo,
                redo: request.redo,
                mergeKey: request.mergeKey,
                now: Date.now(),
                dispose: request.dispose,
                tag: request.tag,
                fold: request.fold,
                payload: request.payload,
                waitsOnly: request.waitsOnly,
            }),
            request,
        );
    }

    /** Keep send order for a team transaction whose server reply is still outstanding. */
    public reserveTeamCommand(
        scopeId: HistoryScopeId,
        request: HistoryPushRequest & {
            undo: HistoryCommandBody["undo"];
            redo: HistoryCommandBody["redo"];
            dispose?: () => void;
            fold?: HistoryCommandBody["fold"];
            payload?: unknown;
        },
    ): (landed: boolean, prefix?: HistoryCommandBody) => void {
        if (this.suppressionDepth > 0) {
            request.dispose?.();
            return () => {};
        }
        const entry = createCommandEntry({ ...request, scopeId, now: Date.now(), waitsOnly: true });
        const stack = this.ensureStack(scopeId);
        const retained = stack.reserveCommand(entry, { now: entry.createdAt, mergeWindowMs: request.mergeWindowMs });
        this.touch(scopeId);
        this.events.emit("changed", { scopeId, cause: "record" });
        return (landed, prefix) => {
            if (stack.settleCommand(retained, landed, prefix)) {
                this.events.emit("changed", { scopeId, cause: landed ? "record" : "clear" });
            }
        };
    }

    /**
     * Record one operation that left a step on several stacks, and one step on `scopeId` that takes
     * those steps back together.
     *
     * Each member is an ordinary command entry on its own stack, so Ctrl+Z on that stack takes back
     * that stack's share and nothing else. The group step takes a member back only while the
     * member's entry is the top of its stack - the very step Ctrl+Z there would take - so the stacks
     * never disagree about what has been undone, whichever door undid it:
     *
     *  - a member already taken back on its own stack is where the group is going, and is passed
     *    over in silence;
     *  - a member with newer steps above it cannot be taken back without undoing those first, which
     *    would be undoing out of order. It is left alone and reported in `skipped`.
     *
     * Redo is the mirror image. The group step is spent either way: a press that could take back
     * nothing still moves the group across, so the press after it reaches the group before.
     *
     * Member stacks are held for as long as the group step exists ({@link hold}). Without that a
     * replace across twenty scenes nobody has open would lose twelve of them to the retention cap the
     * next time any tab closed, and the group would report them skipped for no reason the author did.
     *
     * Member inverses must be synchronous: the group step runs them all inside one step of its own.
     */
    public pushGroup(
        scopeId: HistoryScopeId,
        request: HistoryPushRequest & {
            members: readonly HistoryGroupMember[];
            /** Told after every group step what it did; it must not throw, and is guarded anyway. */
            onStep?: (step: HistoryGroupStep) => void;
        },
    ): boolean {
        if (this.suppressionDepth > 0 || request.members.length === 0) {
            return false;
        }
        this.commandPushes += 1;
        const now = Date.now();
        const members: HeldGroupMember[] = request.members.map(member => {
            const state = { applied: true };
            const entry = createCommandEntry({
                scopeId: member.scopeId,
                label: member.label,
                undo: () => {
                    member.undo();
                    state.applied = false;
                },
                redo: () => {
                    member.redo();
                    state.applied = true;
                },
                mergeKey: member.mergeKey,
                now,
            });
            this.pushEntry(entry, member);
            return { scopeId: member.scopeId, entry, state };
        });
        const releases = members.map(member => this.hold(member.scopeId));
        const report = (step: HistoryGroupStep) => {
            try {
                request.onStep?.(step);
            } catch (error) {
                // The members have already moved; failing the group step now would put it back
                // over stacks that no longer match it.
                console.warn("[History] a group step's report threw", error);
            }
        };
        return this.pushEntry(
            createCommandEntry({
                scopeId,
                label: request.label,
                undo: () => report(this.stepGroup("undo", members)),
                redo: () => report(this.stepGroup("redo", members)),
                mergeKey: request.mergeKey,
                now,
                dispose: () => releases.forEach(release => release()),
            }),
            request,
        );
    }

    /**
     * Keep a scope's stack through eviction until the returned release is called, whether or not an
     * editor has it registered. For a step on another stack that still needs this one to run.
     */
    public hold(scopeId: HistoryScopeId): () => void {
        this.holds.set(scopeId, (this.holds.get(scopeId) ?? 0) + 1);
        let released = false;
        return () => {
            if (released) {
                return;
            }
            released = true;
            const remaining = (this.holds.get(scopeId) ?? 1) - 1;
            if (remaining > 0) {
                this.holds.set(scopeId, remaining);
            } else {
                this.holds.delete(scopeId);
            }
        };
    }

    /**
     * Drop one family's command entries from a stack, keeping everything else on it.
     *
     * For a stack several owners share - the project's - when one owner's steps stop being safe to
     * take back and the others' do not.
     */
    public dropTagged(scopeId: HistoryScopeId, tag: string): void {
        const stack = this.stacks.get(scopeId);
        if (stack && stack.dropWhere(entry => entry.tag === tag) > 0) {
            this.events.emit("changed", { scopeId, cause: "clear" });
        }
    }

    /**
     * Run `fn` as one undoable step: capture, mutate, capture, record the pair.
     *
     * Use it when the mutation is a self-contained call. When the edit is spread over a long
     * handler with early returns, {@link checkpoint} in front of it is the honest shape.
     */
    public run<T, S = unknown>(
        scopeId: HistoryScopeId,
        request: HistoryPushRequest & { equals?: (a: S, b: S) => boolean },
        fn: () => T,
    ): T {
        const scope = this.scopes.get(scopeId) as HistoryScope<S> | undefined;
        if (!scope || this.suppressionDepth > 0) {
            return fn();
        }
        const before = scope.capture();
        const result = fn();
        const after = scope.capture();
        if (before !== null && after !== null) {
            this.pushSnapshot<S>(scopeId, { ...request, before, after });
        }
        return result;
    }

    /**
     * End the current merge group for a scope, so the next edit starts a fresh undo step even if it
     * would otherwise fold into the last one.
     */
    public breakMerge(scopeId: HistoryScopeId): void {
        this.stacks.get(scopeId)?.breakMerge();
    }

    /** True while an entry is being applied - the signal document services use to skip re-recording. */
    public isRestoring(): boolean {
        return this.suppressionDepth > 0;
    }

    /** True only while an undo or redo is being applied, not while recording is merely held. */
    public isApplyingStep(): boolean {
        return this.applyingDepth > 0;
    }

    /** Run `fn` with recording turned off. For code that rebuilds state as a side effect of a restore. */
    public withoutRecording<T>(fn: () => T): T {
        this.suppressionDepth += 1;
        try {
            return fn();
        } finally {
            this.suppressionDepth -= 1;
        }
    }

    // === Applying ===========================================================

    public canUndo(scopeId?: HistoryScopeId): boolean {
        const id = scopeId ?? this.activeScopeId;
        return !!id && (!!this.stacks.get(id)?.canUndo() || this.hasOpenEdit(id));
    }

    public canRedo(scopeId?: HistoryScopeId): boolean {
        const id = scopeId ?? this.activeScopeId;
        return !!id && !!this.stacks.get(id)?.canRedo();
    }

    /** What the next undo would reverse, for a menu item or tooltip. */
    public peekUndo(scopeId?: HistoryScopeId): HistoryLabel | null {
        const id = scopeId ?? this.activeScopeId;
        return (id ? this.stacks.get(id)?.peekUndo()?.label : null) ?? null;
    }

    public peekRedo(scopeId?: HistoryScopeId): HistoryLabel | null {
        const id = scopeId ?? this.activeScopeId;
        return (id ? this.stacks.get(id)?.peekRedo()?.label : null) ?? null;
    }

    /**
     * Undo one step in `scopeId`, or in the active scope.
     *
     * Returns whether a step was taken. `false` covers every reason it could not be: nothing on the
     * stack, the workspace is frozen, no live registration to apply the snapshot through, or an
     * asynchronous entry is still running. In all of them the stack is exactly as it was.
     */
    public undo(scopeId?: HistoryScopeId): boolean {
        return this.step("undo", scopeId);
    }

    public redo(scopeId?: HistoryScopeId): boolean {
        return this.step("redo", scopeId);
    }

    /** Resolves once any asynchronous entry started by {@link undo} / {@link redo} has settled. */
    public async settled(): Promise<void> {
        while (this.pending) {
            await this.pending;
        }
    }

    // === Lifecycle ==========================================================

    public getLimit(): number {
        return this.defaultLimit;
    }

    /** Change the depth of every scope that has not asked for one of its own. */
    public setLimit(limit: number): void {
        const next = Math.max(1, Math.floor(limit));
        if (!Number.isFinite(next) || next === this.defaultLimit) {
            return;
        }
        this.defaultLimit = next;
        for (const [scopeId, stack] of this.stacks) {
            if (this.scopes.get(scopeId)?.limit === undefined) {
                stack.setLimit(next);
                this.events.emit("changed", { scopeId, cause: "limit" });
            }
        }
    }

    /** Override the depth of one scope, whether or not it is registered yet. */
    public setScopeLimit(scopeId: HistoryScopeId, limit: number): void {
        this.ensureStack(scopeId).setLimit(limit);
        this.events.emit("changed", { scopeId, cause: "limit" });
    }

    /** Throw away one scope's stack, keeping its registration. */
    public clearScope(scopeId: HistoryScopeId): void {
        const stack = this.stacks.get(scopeId);
        if (!stack) {
            return;
        }
        stack.clear();
        this.events.emit("changed", { scopeId, cause: "clear" });
    }

    /**
     * Throw away every stack.
     *
     * What a reload from disk needs: every snapshot taken before it describes a document that no
     * longer exists, and applying one would write the pre-reload text back over the new file. There
     * is nothing coherent left to undo *to*, so losing the stacks is the correct trade.
     */
    public clearAll(): void {
        const ids = [...this.stacks.keys()];
        for (const stack of this.stacks.values()) {
            stack.clear();
        }
        for (const id of ids) {
            this.events.emit("changed", { scopeId: id, cause: "clear" });
        }
    }

    /** Drop the stacks whose scope id starts with `prefix` - one story's scenes, say. */
    public clearMatching(predicate: (scopeId: HistoryScopeId) => boolean): void {
        for (const [scopeId, stack] of this.stacks) {
            if (!predicate(scopeId)) {
                continue;
            }
            stack.clear();
            this.stacks.delete(scopeId);
            const index = this.touchOrder.indexOf(scopeId);
            if (index >= 0) {
                this.touchOrder.splice(index, 1);
            }
            this.events.emit("changed", { scopeId, cause: "clear" });
        }
    }

    public on<K extends keyof HistoryEvents>(
        event: K,
        handler: (data: HistoryEvents[K]) => void,
    ): () => void {
        return this.events.on(event, handler);
    }

    public override dispose(_ctx: WorkspaceContext): void {
        this.scopes.clear();
        // Through each stack's own clear, so every entry's disposer runs: an entry that kept bytes
        // aside for its undo releases them when the workspace that could undo it is gone.
        for (const stack of this.stacks.values()) {
            stack.clear();
        }
        this.stacks.clear();
        this.touchOrder.length = 0;
        this.holds.clear();
        this.openEdits.clear();
        this.activeScopeId = null;
        this.suppressionDepth = 0;
        this.pending = null;
        this.events.clear();
    }

    /**
     * Say which stacks take command entries only - a team server's documents - or (null) none.
     *
     * The snapshot and checkpoint entries those stacks already hold are dropped as they are named:
     * they describe a copy that is no longer written directly, and applying one now would change
     * this window behind the server's back (or, refused, do nothing visible).
     */
    public setManagedScopes(predicate: ((scopeId: HistoryScopeId) => boolean) | null): void {
        this.managed = predicate;
        if (!predicate) {
            return;
        }
        for (const [scopeId, stack] of this.stacks) {
            if (predicate(scopeId) && stack.dropAny(entry => entry.body.kind !== "command") > 0) {
                this.events.emit("changed", { scopeId, cause: "clear" });
            }
        }
    }

    /** See {@link commandPushes}. */
    public getCommandPushCount(): number {
        return this.commandPushes;
    }

    /** Drop every entry carrying `tag`, on every stack. */
    public dropTaggedEverywhere(tag: string): void {
        for (const scopeId of [...this.stacks.keys()]) {
            this.dropTagged(scopeId, tag);
        }
    }

    /** Depths of every live stack, for diagnostics and tests. */
    public describe(): Array<{ scopeId: HistoryScopeId; undo: number; redo: number; registered: boolean }> {
        return [...this.stacks.entries()].map(([scopeId, stack]) => ({
            scopeId,
            undo: stack.undoDepth,
            redo: stack.redoDepth,
            registered: this.scopes.has(scopeId),
        }));
    }

    // === Internals ==========================================================

    private pushEntry(entry: HistoryEntry, request: HistoryPushRequest): boolean {
        if (entry.body.kind !== "command" && this.managed?.(entry.scopeId)) {
            // A snapshot of a document a team server owns: see {@link managed}.
            return false;
        }
        this.closeOpenEdits(entry.scopeId);
        const stack = this.ensureStack(entry.scopeId);
        stack.push(entry, { now: entry.createdAt, mergeWindowMs: request.mergeWindowMs });
        this.touch(entry.scopeId);
        this.events.emit("changed", { scopeId: entry.scopeId, cause: "record" });
        return true;
    }

    private hasOpenEdit(scopeId: HistoryScopeId): boolean {
        return [...(this.openEdits.get(scopeId) ?? [])].some(edit => edit.isOpen());
    }

    /** While recording is off the edits would be closed into nothing, so they are left waiting. */
    private closeOpenEdits(scopeId: HistoryScopeId): void {
        if (this.suppressionDepth > 0) {
            return;
        }
        for (const edit of [...(this.openEdits.get(scopeId) ?? [])]) {
            edit.close();
        }
    }

    private step(direction: "undo" | "redo", scopeId?: HistoryScopeId): boolean {
        const id = scopeId ?? this.activeScopeId;
        if (!id || this.pending || getProjectWriteFreeze()) {
            return false;
        }
        this.closeOpenEdits(id);
        const stack = this.stacks.get(id);
        if (!stack) {
            return false;
        }
        const entry = direction === "undo" ? stack.takeUndo() : stack.takeRedo();
        if (!entry) {
            return false;
        }

        const put = direction === "undo"
            ? () => stack.restoreUndo(entry)
            : () => stack.restoreRedo(entry);
        const accept = direction === "undo"
            ? () => stack.acceptUndo(entry)
            : () => stack.acceptRedo(entry);

        let result: void | Promise<void>;
        this.suppressionDepth += 1;
        this.applyingDepth += 1;
        try {
            result = this.applyEntry(entry, direction);
        } catch (error) {
            this.suppressionDepth -= 1;
            put();
            console.error(`[History] ${direction} failed in ${id}`, error);
            return false;
        } finally {
            this.applyingDepth -= 1;
        }

        if (!(result instanceof Promise)) {
            this.suppressionDepth -= 1;
            if (accept()) {
                this.touch(id);
                this.events.emit("changed", { scopeId: id, cause: direction });
            }
            return true;
        }

        // An entry that only waits gives recording back now; see `HistoryCommandBody.waitsOnly`.
        const waitsOnly = entry.body.kind === "command" && entry.body.waitsOnly === true;
        if (waitsOnly) {
            this.suppressionDepth -= 1;
        }
        let retained = false;
        const pending = result
            .then(() => {
                retained = accept();
            })
            .catch(error => {
                retained = put();
                console.error(`[History] ${direction} failed in ${id}`, error);
            })
            .finally(() => {
                if (this.pending !== pending) return;
                if (!waitsOnly) {
                    this.suppressionDepth -= 1;
                }
                this.pending = null;
                if (retained) {
                    this.touch(id);
                    this.events.emit("changed", { scopeId: id, cause: direction });
                }
            });
        this.pending = pending;
        return true;
    }

    /**
     * Step every member of a group whose entry is the next step of its own stack. Runs inside the
     * group entry's own step, so it is synchronous and already guarded by the freeze check.
     */
    private stepGroup(direction: "undo" | "redo", members: readonly HeldGroupMember[]): HistoryGroupStep {
        const stepped: HistoryScopeId[] = [];
        const skipped: HistoryScopeId[] = [];
        for (const member of members) {
            const stack = this.stacks.get(member.scopeId);
            const next = direction === "undo" ? stack?.peekUndo() : stack?.peekRedo();
            if (next === member.entry) {
                (this.step(direction, member.scopeId) ? stepped : skipped).push(member.scopeId);
                continue;
            }
            const alreadyThere = direction === "undo" ? !member.state.applied : member.state.applied;
            if (!alreadyThere) {
                skipped.push(member.scopeId);
            }
        }
        return { direction, stepped, skipped };
    }

    /**
     * Apply one entry in one direction.
     *
     * Throws (rather than returning false) when a checkpoint cannot be applied, so the caller's
     * catch puts the entry back: a checkpoint whose scope has gone is not "nothing to do", it is an
     * undo the author asked for and did not get.
     */
    private applyEntry(entry: HistoryEntry, direction: "undo" | "redo"): void | Promise<void> {
        if (entry.body.kind === "command") {
            return direction === "undo" ? entry.body.undo() : entry.body.redo();
        }

        const scope = this.scopes.get(entry.scopeId);
        if (!scope) {
            throw new Error(`No live registration for history scope "${entry.scopeId}"`);
        }

        if (entry.body.kind === "snapshot") {
            const { before, after } = entry.body;
            if (direction === "undo") {
                scope.apply(before.value, after.value);
            } else {
                scope.apply(after.value, before.value);
            }
            return;
        }

        // Checkpoint: the "after" side is whatever is live at the moment of the first undo, which is
        // also the only moment it can be read. Captured once and kept, so redo is repeatable.
        if (direction === "undo") {
            const present = scope.capture();
            if (present === null) throw new Error(`Cannot capture history scope "${entry.scopeId}"`);
            entry.body.after = { value: present };
            scope.apply(entry.body.before.value, present);
            return;
        }
        if (!entry.body.after) {
            throw new Error(`Nothing to redo for history entry ${entry.id}`);
        }
        scope.apply(entry.body.after.value, entry.body.before.value);
    }

    private ensureStack(scopeId: HistoryScopeId): HistoryStack {
        let stack = this.stacks.get(scopeId);
        if (!stack) {
            stack = new HistoryStack(this.scopes.get(scopeId)?.limit ?? this.defaultLimit);
            this.stacks.set(scopeId, stack);
        }
        return stack;
    }

    private touch(scopeId: HistoryScopeId): void {
        const index = this.touchOrder.indexOf(scopeId);
        if (index >= 0) {
            this.touchOrder.splice(index, 1);
        }
        this.touchOrder.push(scopeId);
    }

    /**
     * Drop the least-recently-touched stacks that nothing is registered against any more.
     *
     * An evicted stack's entries leave for good, so they are let go as a clear lets them go.
     */
    private evictInactive(): void {
        const inactive = this.touchOrder.filter(id =>
            !this.scopes.has(id) && this.stacks.has(id) && !isWindowStack(id) && !this.holds.has(id));
        const excess = inactive.length - RETAINED_INACTIVE_SCOPES;
        for (let i = 0; i < excess; i++) {
            const scopeId = inactive[i];
            this.stacks.get(scopeId)?.clear();
            this.stacks.delete(scopeId);
            const index = this.touchOrder.indexOf(scopeId);
            if (index >= 0) {
                this.touchOrder.splice(index, 1);
            }
            this.events.emit("changed", { scopeId, cause: "evict" });
        }
    }
}
