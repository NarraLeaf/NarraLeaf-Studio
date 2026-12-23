import { describe, expect, it } from "vitest";
import type { TranslationKey } from "@shared/i18n";
import {
    createCheckpointEntry,
    createCommandEntry,
    createSnapshotEntry,
    HistoryStack,
    type HistoryEntry,
} from "./historyModel";

const LABEL = { key: "workspace.history.entry.edit" as TranslationKey };

function checkpoint(before: unknown, now: number, mergeKey?: string): HistoryEntry {
    return createCheckpointEntry({ scopeId: "s", label: LABEL, before, mergeKey, now });
}

function snapshot(before: unknown, after: unknown, now: number, mergeKey?: string): HistoryEntry {
    return createSnapshotEntry({ scopeId: "s", label: LABEL, before, after, mergeKey, now });
}

describe("HistoryStack", () => {
    it("pushes and pops in order", () => {
        const stack = new HistoryStack();
        stack.push(checkpoint("a", 0), { now: 0 });
        stack.push(checkpoint("b", 1), { now: 1 });

        expect(stack.undoDepth).toBe(2);
        const top = stack.takeUndo();
        expect((top?.body as { before: { value: unknown } }).before.value).toBe("b");
    });

    it("clears redo on a fresh push, so a new branch cannot reapply the abandoned one", () => {
        const stack = new HistoryStack();
        stack.push(checkpoint("a", 0), { now: 0 });
        const entry = stack.takeUndo()!;
        stack.acceptUndo(entry);
        expect(stack.redoDepth).toBe(1);

        stack.push(checkpoint("c", 10_000), { now: 10_000 });
        expect(stack.redoDepth).toBe(0);
    });

    it("merges two checkpoints with the same key inside the window, keeping the older before", () => {
        const stack = new HistoryStack();
        stack.push(checkpoint("first", 0, "drag"), { now: 0, mergeWindowMs: 800 });
        stack.push(checkpoint("second", 100, "drag"), { now: 100, mergeWindowMs: 800 });

        expect(stack.undoDepth).toBe(1);
        expect((stack.peekUndo()?.body as { before: { value: unknown } }).before.value).toBe("first");
    });

    it("merges two snapshots by taking the newer after", () => {
        const stack = new HistoryStack();
        stack.push(snapshot("a0", "a1", 0, "drag"), { now: 0 });
        stack.push(snapshot("a1", "a2", 100, "drag"), { now: 100 });

        expect(stack.undoDepth).toBe(1);
        const body = stack.peekUndo()?.body as { before: { value: unknown }; after: { value: unknown } };
        expect(body.before.value).toBe("a0");
        expect(body.after.value).toBe("a2");
    });

    it("does not merge past the window", () => {
        const stack = new HistoryStack();
        stack.push(checkpoint("first", 0, "drag"), { now: 0, mergeWindowMs: 800 });
        stack.push(checkpoint("second", 5000, "drag"), { now: 5000, mergeWindowMs: 800 });
        expect(stack.undoDepth).toBe(2);
    });

    it("does not merge across kinds", () => {
        const stack = new HistoryStack();
        stack.push(checkpoint("a", 0, "k"), { now: 0 });
        stack.push(snapshot("a", "b", 10, "k"), { now: 10 });
        expect(stack.undoDepth).toBe(2);
    });

    it("never merges commands, whose inverses do not compose", () => {
        const stack = new HistoryStack();
        const command = () =>
            createCommandEntry({ scopeId: "s", label: LABEL, undo: () => {}, redo: () => {}, mergeKey: "k", now: 0 });
        stack.push(command(), { now: 0 });
        stack.push(command(), { now: 1 });
        expect(stack.undoDepth).toBe(2);
    });

    it("merges a command only when the older one folds the newer in", () => {
        const stack = new HistoryStack();
        const taken: unknown[] = [];
        const command = (payload: string, now: number, fold?: (incoming: { payload?: unknown }) => boolean | "keep-label") =>
            createCommandEntry({ scopeId: "s", label: LABEL, undo: () => {}, redo: () => {}, mergeKey: "k", now, payload, fold });
        stack.push(command("a", 0, incoming => { taken.push(incoming.payload); return true; }), { now: 0 });
        stack.push(command("b", 10), { now: 10 });
        expect(stack.undoDepth).toBe(1);
        expect(taken).toEqual(["b"]);

        // One that takes in a consequence of itself keeps its own name.
        const kept = new HistoryStack();
        kept.push({ ...command("a", 0, () => "keep-label"), label: { ...LABEL, params: { name: "edit" } } }, { now: 0 });
        kept.push(command("b", 100), { now: 100 });
        expect(kept.undoDepth).toBe(1);
        expect(kept.peekUndo()?.label.params).toEqual({ name: "edit" });

        // A fold that declines keeps them apart, and so does the merge window.
        stack.breakMerge();
        stack.push(command("c", 20, () => false), { now: 20 });
        stack.push(command("d", 30), { now: 30 });
        expect(stack.undoDepth).toBe(3);
        stack.push(command("e", 40, () => true), { now: 40 });
        stack.push(command("f", 5000), { now: 5000 });
        expect(stack.undoDepth).toBe(5);
    });

    it("breakMerge ends the group for exactly one push", () => {
        const stack = new HistoryStack();
        stack.push(checkpoint("a", 0, "typing"), { now: 0 });
        stack.breakMerge();
        stack.push(checkpoint("b", 10, "typing"), { now: 10 });
        expect(stack.undoDepth).toBe(2);

        stack.push(checkpoint("c", 20, "typing"), { now: 20 });
        expect(stack.undoDepth).toBe(2);
    });

    it("drops the oldest entries past the limit", () => {
        const stack = new HistoryStack(3);
        for (let i = 0; i < 5; i++) {
            stack.push(checkpoint(i, i * 10_000), { now: i * 10_000 });
        }
        expect(stack.undoDepth).toBe(3);
        expect((stack.listUndo()[0].body as { before: { value: unknown } }).before.value).toBe(2);
    });

    it("re-trims when the limit shrinks", () => {
        const stack = new HistoryStack(10);
        for (let i = 0; i < 6; i++) {
            stack.push(checkpoint(i, i * 10_000), { now: i * 10_000 });
        }
        stack.setLimit(2);
        expect(stack.undoDepth).toBe(2);
    });

    it("puts an entry back untouched when the caller could not run it", () => {
        const stack = new HistoryStack();
        stack.push(checkpoint("a", 0), { now: 0 });
        const entry = stack.takeUndo()!;
        stack.restoreUndo(entry);
        expect(stack.undoDepth).toBe(1);
        expect(stack.redoDepth).toBe(0);
    });

    it("blocks merging across an undo, so redo-then-edit does not fold into the redone step", () => {
        const stack = new HistoryStack();
        stack.push(checkpoint("a", 0, "typing"), { now: 0 });
        const entry = stack.takeUndo()!;
        stack.acceptUndo(entry);
        const redone = stack.takeRedo()!;
        stack.acceptRedo(redone);

        stack.push(checkpoint("b", 10, "typing"), { now: 10 });
        expect(stack.undoDepth).toBe(2);
    });

    it("brings a pending tail back after the confirmed entry it merged into was trimmed", () => {
        const stack = new HistoryStack(2);
        const disposed: string[] = [];
        const command = (payload: string, now: number, fold?: (incoming: { payload?: unknown }) => boolean) =>
            createCommandEntry({
                scopeId: "s", label: LABEL, undo: () => {}, redo: () => {}, mergeKey: "k", now, payload, fold,
                dispose: () => disposed.push(payload),
            });
        const payloads = () => stack.listUndo().map(entry => (entry.body as { payload?: unknown }).payload);

        const first = command("a", 0, () => true);
        expect(stack.reserveCommand(first, { now: 0, mergeWindowMs: 800 })).toBe(first);
        expect(stack.settleCommand(first, true)).toBe(true);
        // The second reservation folds into the confirmed entry, so it has no group of its own.
        expect(stack.reserveCommand(command("b", 10), { now: 10, mergeWindowMs: 800 })).toBe(first);
        expect(payloads()).toEqual(["a"]);

        // Confirmed steps carry the entry past the limit before the server answers the fold.
        stack.push(command("c", 1000), { now: 1000 });
        stack.push(command("d", 2000), { now: 2000 });
        expect(payloads()).toEqual(["c", "d"]);

        expect(stack.settleCommand(first, true)).toBe(true);
        // Back below the steps sent after it; the next ordinary push trims it if still full.
        expect(payloads()).toEqual(["a", "c", "d"]);

        stack.clear();
        // Trimmed once while it was reserved; being put back and cleared must not release it twice.
        expect(disposed).toEqual(["a", "c", "d"]);
    });
});

describe("dropping one family of commands", () => {
    function command(tag: string | undefined, onDispose: () => void, now: number): HistoryEntry {
        return createCommandEntry({ scopeId: "s", label: LABEL, undo: () => undefined, redo: () => undefined, now, tag, dispose: onDispose });
    }

    it("takes its entries off both sides, lets them go, and leaves every other entry in order", () => {
        const stack = new HistoryStack();
        const disposed: string[] = [];
        const kept = command(undefined, () => disposed.push("kept"), 0);
        stack.push(kept, { now: 0 });
        stack.push(command("library", () => disposed.push("library-undo"), 1), { now: 1 });
        stack.push(checkpoint("tagless snapshot side", 2), { now: 2 });
        stack.push(command("library", () => disposed.push("library-redo"), 3), { now: 3 });
        stack.acceptUndo(stack.takeUndo()!);

        expect(stack.dropWhere(entry => entry.tag === "library")).toBe(2);
        expect(disposed.sort()).toEqual(["library-redo", "library-undo"]);
        expect(stack.redoDepth).toBe(0);
        expect(stack.listUndo().map(entry => entry.body.kind)).toEqual(["command", "checkpoint"]);
        expect(stack.listUndo()[0]).toBe(kept);
    });

    it("never drops a snapshot or a checkpoint, whatever the predicate says", () => {
        const stack = new HistoryStack();
        stack.push(checkpoint("a", 0), { now: 0 });
        stack.push(snapshot("a", "b", 1), { now: 1 });
        expect(stack.dropWhere(() => true)).toBe(0);
        expect(stack.undoDepth).toBe(2);
    });
});
