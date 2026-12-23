import type { TranslationKey } from "@shared/i18n";

/**
 * The one undo entry shape the whole workspace uses, and the stack that holds them.
 *
 * Before this module every editor grew its own undo: two `useRef` stacks in the story scene
 * controller, two more in the story motion tab, a `{past, present, future}` reducer in the audio
 * preview, a private `Map<surfaceId, {undo, redo}>` in `UIEditorHistoryService`, another in
 * `LocalBlueprintService`. Five implementations of the same data structure, five limits, five
 * definitions of "these two edits merge", and - the part that actually hurt - no way for anything
 * outside an editor to put a step onto a stack. `storySceneUndoBridge` exists only because a script
 * import had to reach into a mounted tab's refs to leave a checkpoint behind.
 *
 * Nothing here knows about services, React or documents on purpose: it is a data structure with
 * tests, and {@link HistoryService} is the part that knows what a snapshot means.
 */

/** Deferred translation of what an entry did, so a menu can say "Undo delete character". */
export type HistoryLabel = {
    key: TranslationKey;
    params?: Record<string, string | number>;
};

/**
 * Which stack an entry belongs to. Built by `historyScopes.ts` rather than spelled out at call
 * sites - a scope id is a key into a Map, and a typo produces a second, silently empty stack.
 */
export type HistoryScopeId = string;

/** Boxed so that `undefined` is a legitimate snapshot value and not "nothing captured yet". */
export type HistorySnapshotBox = { value: unknown };

export type HistoryEntryBody =
    /**
     * The state *before* an edit, captured on the way in. The state after is whatever is live when
     * undo runs, so the entry is complete from one call at the mutation site - the shape every
     * `recordHistory()` call site in the editors already had.
     */
    | { kind: "checkpoint"; before: HistorySnapshotBox; after: HistorySnapshotBox | null }
    /** Both sides known at push time - the shape `UIEditorHistoryService` and blueprints record. */
    | { kind: "snapshot"; before: HistorySnapshotBox; after: HistorySnapshotBox }
    /**
     * Neither side is a snapshot: the entry carries its own inverse. What an operation with effects
     * outside one document needs (deleting an asset moves a file; putting it back moves it back).
     */
    | HistoryCommandBody;

/**
 * An entry that carries its own inverse.
 *
 * `fold` and `payload` are for the one kind of command that does compose: two deltas of the same
 * author over the same records, a few hundred milliseconds apart (a team project's interface edits,
 * typed one keystroke at a time). When the stack would merge two commands - same `mergeKey`, inside
 * the window, no barrier - it asks the older one's `fold` whether it can take the newer one in; with
 * no `fold` the answer is no, which is every other command.
 */
export type HistoryCommandBody = {
    kind: "command";
    undo: () => void | Promise<void>;
    redo: () => void | Promise<void>;
    /**
     * Take `incoming` into this entry, or answer false to keep them apart. The step takes the newer
     * one's name, unless the answer is `"keep-label"`: what came in is a consequence of the step.
     */
    fold?: (incoming: HistoryCommandBody) => boolean | "keep-label";
    /** What `fold` reads off an incoming entry. Opaque to the stack. */
    payload?: unknown;
    /**
     * The promise `undo`/`redo` returns only waits - for a server's answer - and writes nothing
     * through the services meanwhile. Recording is then given back as soon as the call returns, so
     * what the author does during the wait still leaves its steps; the step stays pending (no other
     * undo starts) until it settles.
     */
    waitsOnly?: boolean;
};

export type HistoryEntry = {
    readonly id: string;
    readonly scopeId: HistoryScopeId;
    label: HistoryLabel;
    /** Same key within {@link HistoryPushOptions.mergeWindowMs} folds into the previous entry. */
    mergeKey?: string;
    /**
     * Which family of operations left this entry, for a caller that has to drop that family and
     * nothing else from a shared stack (`HistoryStack.dropWhere`). Command entries only.
     */
    tag?: string;
    createdAt: number;
    updatedAt: number;
    body: HistoryEntryBody;
    /**
     * Called once when this entry leaves the stack for good - trimmed past the depth limit,
     * cleared, or dropped because a new edit invalidated the redo branch.
     *
     * For entries that own something outside memory. Deleting an asset moves its bytes to a trash
     * directory instead of unlinking them, and this is what says "that copy is now unreachable, let
     * it go" — without it the trash would grow for the life of the session and a discarded entry
     * would leave a payload nothing can ever restore.
     *
     * Must not throw and must be safe to call after the state it refers to is gone; the stack calls
     * it while unwinding and has nowhere to report a failure.
     */
    dispose?: () => void;
};

export type HistoryPushOptions = {
    now: number;
    mergeWindowMs?: number;
};

/** Undo depth per scope. Snapshots are whole documents, so this is a memory bound, not a taste one. */
export const DEFAULT_HISTORY_LIMIT = 100;
/** How long two same-key edits stay mergeable. A drag emits one per frame; a retype does not. */
export const DEFAULT_MERGE_WINDOW_MS = 800;

let entrySequence = 0;

/** Ids are for equality and debugging only - never persisted, so a counter is enough. */
export function nextHistoryEntryId(): string {
    entrySequence += 1;
    return `h${entrySequence}`;
}

export function createCheckpointEntry(input: {
    scopeId: HistoryScopeId;
    label: HistoryLabel;
    before: unknown;
    mergeKey?: string;
    now: number;
}): HistoryEntry {
    return {
        id: nextHistoryEntryId(),
        scopeId: input.scopeId,
        label: input.label,
        mergeKey: input.mergeKey,
        createdAt: input.now,
        updatedAt: input.now,
        body: { kind: "checkpoint", before: { value: input.before }, after: null },
    };
}

export function createSnapshotEntry(input: {
    scopeId: HistoryScopeId;
    label: HistoryLabel;
    before: unknown;
    after: unknown;
    mergeKey?: string;
    now: number;
}): HistoryEntry {
    return {
        id: nextHistoryEntryId(),
        scopeId: input.scopeId,
        label: input.label,
        mergeKey: input.mergeKey,
        createdAt: input.now,
        updatedAt: input.now,
        body: { kind: "snapshot", before: { value: input.before }, after: { value: input.after } },
    };
}

export function createCommandEntry(input: {
    scopeId: HistoryScopeId;
    label: HistoryLabel;
    undo: () => void | Promise<void>;
    redo: () => void | Promise<void>;
    mergeKey?: string;
    now: number;
    dispose?: () => void;
    tag?: string;
    fold?: HistoryCommandBody["fold"];
    payload?: unknown;
    waitsOnly?: boolean;
}): HistoryEntry {
    return {
        id: nextHistoryEntryId(),
        scopeId: input.scopeId,
        label: input.label,
        mergeKey: input.mergeKey,
        ...(input.tag ? { tag: input.tag } : {}),
        createdAt: input.now,
        updatedAt: input.now,
        body: {
            kind: "command",
            undo: input.undo,
            redo: input.redo,
            ...(input.fold ? { fold: input.fold } : {}),
            ...(input.payload !== undefined ? { payload: input.payload } : {}),
            ...(input.waitsOnly ? { waitsOnly: true } : {}),
        },
        dispose: input.dispose,
    };
}

/** Run an entry's disposer, swallowing anything it throws - see {@link HistoryEntry.dispose}. */
function disposeEntry(entry: HistoryEntry): void {
    try {
        entry.dispose?.();
    } catch (error) {
        console.warn("[History] an entry's disposer threw", error);
    }
}

/**
 * Fold `incoming` into `previous`, or say it cannot be done.
 *
 * The two kinds merge in opposite directions and both are right:
 *
 *  - two checkpoints: keep the *older* `before` and throw the newer one away. The pair describes one
 *    continuous gesture, and the state to return to is the one it started from.
 *  - two snapshots: keep the older `before` and take the newer `after` - same result, stated the
 *    other way round because a snapshot entry carries its end state.
 *
 * Anything else (a command, or the two kinds mixed) does not merge. A command's inverse is not
 * composable in general, and pretending otherwise loses half a gesture - except for a command that
 * says it composes, by carrying a `fold` (see {@link HistoryCommandBody}).
 */
export function mergeHistoryEntries(previous: HistoryEntry, incoming: HistoryEntry): boolean {
    if (previous.body.kind === "checkpoint" && incoming.body.kind === "checkpoint") {
        // The stack moved on, so any `after` recorded by an earlier undo of this entry is stale.
        previous.body.after = null;
        previous.updatedAt = incoming.updatedAt;
        previous.label = incoming.label;
        return true;
    }
    if (previous.body.kind === "snapshot" && incoming.body.kind === "snapshot") {
        previous.body.after = incoming.body.after;
        previous.updatedAt = incoming.updatedAt;
        previous.label = incoming.label;
        return true;
    }
    const folded = previous.body.kind === "command" && incoming.body.kind === "command" && previous.body.fold?.(incoming.body);
    if (folded) {
        previous.updatedAt = incoming.updatedAt;
        if (folded !== "keep-label") {
            previous.label = incoming.label;
        }
        return true;
    }
    return false;
}

/**
 * One scope's undo and redo stacks.
 *
 * Deliberately dumb: it holds entries, enforces the depth limit and decides when two entries merge.
 * It never runs an entry - {@link HistoryService} does, because running one can be asynchronous and
 * can fail, and a data structure that half-applies an edit is worse than none.
 */
export class HistoryStack {
    private undoEntries: HistoryEntry[] = [];
    private redoEntries: HistoryEntry[] = [];
    /** Only the redo branch current at send time belongs to an optimistic command. */
    private readonly provisional = new WeakMap<HistoryEntry, { redo: Set<HistoryEntry>; pending: number }>();
    /** Entries being applied; a cleared entry is released once its operation has finished. */
    private readonly inFlight = new Map<HistoryEntry, boolean>();
    /** Preserve the position of a reserved command while its inverse awaits a reply. */
    private readonly reserved = new WeakSet<HistoryEntry>();
    /** A pending tail can still earn a new slot after its confirmed prefix aged out. */
    private trimmed = new WeakSet<HistoryEntry>();
    /** Entries whose disposer has run: one put back after trimming must not run it a second time. */
    private readonly released = new WeakSet<HistoryEntry>();
    // HistoryService serializes steps, but ordinary edits may arrive during the wait.
    private inverse?: { entry: HistoryEntry; prior: Set<HistoryEntry>; direction: "undo" | "redo" };
    private limit: number;
    /**
     * Set when something states that the next edit begins a new step even if it would otherwise
     * merge - a typed space between two words, a tool change between two drags. Cleared by the next
     * push, so it is a one-shot barrier rather than a mode.
     */
    private mergeBarrier = false;

    constructor(limit: number = DEFAULT_HISTORY_LIMIT) {
        this.limit = Math.max(1, Math.floor(limit));
    }

    public getLimit(): number {
        return this.limit;
    }

    public setLimit(limit: number): void {
        const next = Math.max(1, Math.floor(limit));
        if (!Number.isFinite(next) || next === this.limit) {
            return;
        }
        this.limit = next;
        this.trim();
    }

    public get undoDepth(): number {
        return this.listUndo().length;
    }

    public get redoDepth(): number {
        return this.listRedo().length;
    }

    public canUndo(): boolean {
        return this.undoDepth > 0;
    }

    public canRedo(): boolean {
        return this.peekRedo() !== null;
    }

    public peekUndo(): HistoryEntry | null {
        const undo = this.listUndo();
        return undo[undo.length - 1] ?? null;
    }

    public peekRedo(): HistoryEntry | null {
        const top = this.peekUndo();
        const redo = this.listRedo();
        const next = redo[redo.length - 1];
        return next && !(top && this.provisional.get(top)?.redo.has(next)) ? next : null;
    }

    /** End the current merge group, so the next push starts a fresh entry. */
    public breakMerge(): void {
        this.mergeBarrier = true;
    }

    /** Defer both irreversible changes (eviction and branching) until confirmation. */
    public reserveCommand(entry: HistoryEntry, options: HistoryPushOptions): HistoryEntry {
        const merged = this.tryMerge(entry, options);
        if (merged) {
            const group = this.provisional.get(merged);
            if (group) group.pending++;
            return merged;
        }
        this.reserved.add(entry);
        this.provisional.set(entry, { redo: new Set(this.redoEntries), pending: 1 });
        this.undoEntries.push(entry);
        return entry;
    }

    public settleCommand(entry: HistoryEntry, landed: boolean, prefix?: HistoryCommandBody): boolean {
        const group = this.provisional.get(entry);
        if (landed && prefix) {
            const position = this.undoEntries.indexOf(entry);
            if (position >= 0) {
                const earlier = { ...entry, id: nextHistoryEntryId(), body: prefix, mergeKey: undefined, dispose: undefined };
                this.reserved.add(earlier);
                if (this.inverse?.prior.has(entry)) this.inverse.prior.add(earlier);
                this.undoEntries.splice(position, 0, earlier);
            } else if (this.trimmed.delete(entry)) {
                this.undoEntries.push(entry);
            } else {
                return false;
            }
        } else if (landed && !group && this.trimmed.delete(entry)) {
            // A later reservation merged into this confirmed entry, so it has no group of its own.
            // It was sent before the steps that pushed it out, so it goes back below them and keeps
            // the slot it earned - trimming it again would leave its effect on the document with no
            // step to take it back. The next ordinary push trims it if the stack is still full.
            this.provisional.delete(entry);
            this.undoEntries.unshift(entry);
            return true;
        } else if (!group || (!landed && --group.pending > 0)) {
            return false;
        }
        this.provisional.delete(entry);
        const side = this.undoEntries.includes(entry) ? this.undoEntries : this.redoEntries;
        const index = side.indexOf(entry);
        if (index < 0) {
            // An early undo may still be awaiting its own answer when the original lands.
            if (this.inFlight.get(entry) !== false) return false;
            if (landed) {
                this.trim(1);
                if (group) this.dropRedoBranch(group.redo);
            } else {
                this.inFlight.set(entry, true);
            }
            return true;
        }
        if (landed) {
            // Effects arrive here in server sequence. Rotate only confirmed commands so a
            // pending reservation keeps its position and cannot hide a later independent edit.
            if (side === this.undoEntries) {
                const prior = this.inverse?.prior;
                let position = index;
                for (let i = index + 1; i < side.length; i++) {
                    const next = side[i];
                    if (!this.reserved.has(next) || prior?.has(next) !== prior?.has(entry)) break;
                    if (this.provisional.has(next)) continue;
                    side[position] = next;
                    position = i;
                }
                side[position] = entry;
            }
            this.trim();
            // An early undo can have added valid redo entries since this edit was sent.
            if (group) this.dropRedoBranch(group.redo);
        } else {
            side.splice(index, 1);
            this.release(entry);
        }
        return true;
    }

    /**
     * Add an entry, merging it into the previous one when both ask for it.
     *
     * Any push clears the redo stack: the author has taken a different branch, and keeping the old
     * one around means a later Ctrl+Shift+Z reapplies an edit to a document it no longer fits.
     */
    public push(entry: HistoryEntry, options: HistoryPushOptions): "pushed" | "merged" {
        const merged = this.tryMerge(entry, options);
        if (!merged) {
            this.undoEntries.push(entry);
            this.trim();
        }
        this.dropRedoBranch();
        return merged ? "merged" : "pushed";
    }

    private tryMerge(entry: HistoryEntry, options: HistoryPushOptions): HistoryEntry | null {
        const previous = this.undoEntries[this.undoEntries.length - 1];
        const window = options.mergeWindowMs ?? DEFAULT_MERGE_WINDOW_MS;
        const mergeable =
            !this.mergeBarrier &&
            !!entry.mergeKey &&
            previous?.mergeKey === entry.mergeKey &&
            options.now - previous.updatedAt <= window;
        this.mergeBarrier = false;

        return mergeable && previous && mergeHistoryEntries(previous, entry) ? previous : null;
    }

    /** Take the top undo entry off. The caller runs it and then calls {@link acceptUndo} or {@link restoreUndo}. */
    public takeUndo(): HistoryEntry | null {
        return this.take(this.undoEntries);
    }

    public takeRedo(): HistoryEntry | null {
        return this.canRedo() ? this.take(this.redoEntries) : null;
    }

    /** The entry ran: it is now redoable. */
    public acceptUndo(entry: HistoryEntry): boolean {
        return this.finish(entry, this.redoEntries, true);
    }

    /** The entry ran: it is undoable again. */
    public acceptRedo(entry: HistoryEntry): boolean {
        return this.finish(entry, this.undoEntries, true);
    }

    /** The entry did not run - put it back where it was, unchanged. */
    public restoreUndo(entry: HistoryEntry): boolean {
        return this.finish(entry, this.undoEntries, false);
    }

    public restoreRedo(entry: HistoryEntry): boolean {
        return this.finish(entry, this.redoEntries, false);
    }

    public clear(): void {
        this.trimmed = new WeakSet();
        [...this.undoEntries, ...this.redoEntries].forEach(entry => this.release(entry));
        this.undoEntries = [];
        this.redoEntries = [];
        for (const entry of this.inFlight.keys()) {
            this.inFlight.set(entry, true);
        }
        this.mergeBarrier = false;
    }

    private take(entries: HistoryEntry[]): HistoryEntry | null {
        const entry = entries.pop() ?? null;
        if (entry) {
            this.inFlight.set(entry, false);
            if (this.reserved.has(entry)) {
                this.inverse = {
                    entry,
                    prior: new Set(this.undoEntries),
                    direction: entries === this.undoEntries ? "undo" : "redo",
                };
                // A new edit must not merge across the command awaiting its inverse.
                this.breakMerge();
            }
        }
        return entry;
    }

    private finish(entry: HistoryEntry, entries: HistoryEntry[], barrier: boolean): boolean {
        const discarded = this.inFlight.get(entry) === true;
        const index = this.inverse?.entry === entry ? this.firstLaterEdit(this.inverse.prior) : -1;
        if (this.inverse?.entry === entry) this.inverse = undefined;
        this.inFlight.delete(entry);
        if (discarded) {
            this.release(entry);
            return false;
        }
        if (index >= 0 && entries === this.undoEntries) {
            // A refused undo or successful redo belongs below edits made during the wait.
            entries.splice(index, 0, entry);
            this.trim();
        } else {
            if (index >= 0) {
                // A subsequent edit branches only once it lands.
                for (const later of this.undoEntries.slice(index)) {
                    const group = this.provisional.get(later);
                    if (!group) {
                        this.release(entry);
                        return false;
                    }
                    group.redo.add(entry);
                }
            }
            entries.push(entry);
        }
        if (barrier) this.mergeBarrier = true;
        return true;
    }

    /**
     * The author took a different branch, so the redo side describes a document that no longer
     * exists. Those entries are unreachable from here on, which is exactly when their disposers run.
     */
    private dropRedoBranch(branch?: Set<HistoryEntry>): void {
        const dropped = branch ? this.redoEntries.filter(entry => branch.has(entry)) : this.redoEntries;
        this.redoEntries = branch ? this.redoEntries.filter(entry => !branch.has(entry)) : [];
        dropped.forEach(entry => this.release(entry));
    }

    /**
     * Drop the entries `predicate` picks, from both sides, and let them go. Returns how many.
     *
     * For command entries only: each one acts on records it names and holds, so the steps on either
     * side of a dropped one still mean what they meant. A snapshot or checkpoint taken out of the
     * middle would leave its neighbours describing documents that never followed one another.
     */
    public dropWhere(predicate: (entry: HistoryEntry) => boolean): number {
        const keep = (entry: HistoryEntry) => entry.body.kind !== "command" || !predicate(entry);
        const dropped = [
            ...this.undoEntries.filter(entry => !keep(entry)),
            ...this.redoEntries.filter(entry => !keep(entry)),
        ];
        const running = [...this.inFlight].filter(([entry, discarded]) => !discarded && !keep(entry));
        if (dropped.length === 0 && running.length === 0) {
            return 0;
        }
        this.undoEntries = this.undoEntries.filter(keep);
        this.redoEntries = this.redoEntries.filter(keep);
        for (const [entry] of running) this.inFlight.set(entry, true);
        this.mergeBarrier = true;
        dropped.forEach(entry => this.release(entry));
        return dropped.length + running.length;
    }

    /**
     * Drop every entry `predicate` names, of any kind.
     *
     * Unlike {@link dropWhere}, for the one caller that is letting go of every snapshot and checkpoint
     * of a stack at once (`HistoryService.setManagedScopes`): with all of them gone there are no
     * neighbours left describing documents that never followed one another.
     */
    public dropAny(predicate: (entry: HistoryEntry) => boolean): number {
        const dropped = [
            ...this.undoEntries.filter(predicate),
            ...this.redoEntries.filter(predicate),
        ];
        if (dropped.length === 0) {
            return 0;
        }
        this.undoEntries = this.undoEntries.filter(entry => !predicate(entry));
        this.redoEntries = this.redoEntries.filter(entry => !predicate(entry));
        this.mergeBarrier = true;
        dropped.forEach(entry => this.release(entry));
        return dropped.length;
    }

    private firstLaterEdit(prior: Set<HistoryEntry>): number {
        return this.undoEntries.findIndex(item => !prior.has(item));
    }

    // Match the optimistic document while the inverse is in flight. The backing stacks
    // retain the original branch until its server outcome is known.
    public listUndo(): readonly HistoryEntry[] {
        const step = this.inverse;
        if (step?.direction !== "redo" || this.inFlight.get(step.entry)) return this.undoEntries;
        const undo = this.undoEntries.slice();
        const index = this.firstLaterEdit(step.prior);
        undo.splice(index < 0 ? undo.length : index, 0, step.entry);
        return undo;
    }

    public listRedo(): readonly HistoryEntry[] {
        const step = this.inverse;
        if (step?.direction !== "undo" || this.inFlight.get(step.entry)) return this.redoEntries;
        if (this.firstLaterEdit(step.prior) >= 0) return [];
        return [...this.redoEntries, step.entry];
    }

    private trim(inFlight = 0): void {
        if (this.undoEntries.length + inFlight <= this.limit) {
            return;
        }
        // Later edits can land before an older reservation. Only confirmed entries use capacity.
        const confirmed = this.undoEntries.filter(entry => !this.provisional.has(entry));
        const excess = confirmed.length + inFlight - this.limit;
        if (excess <= 0) return;
        const dropped = new Set(confirmed.slice(0, excess));
        for (const entry of dropped) if (this.reserved.has(entry)) this.trimmed.add(entry);
        this.undoEntries = this.undoEntries.filter(entry => !dropped.has(entry));
        dropped.forEach(entry => this.release(entry));
    }

    /**
     * Run an entry's disposer, at most once per entry: a reserved entry trimmed for capacity may be
     * put back when its answer lands, and must not be released a second time when it finally goes.
     */
    private release(entry: HistoryEntry): void {
        if (this.released.has(entry)) return;
        this.released.add(entry);
        disposeEntry(entry);
    }
}
