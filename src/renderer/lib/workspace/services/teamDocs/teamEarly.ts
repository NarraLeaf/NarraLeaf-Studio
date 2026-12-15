import type { LiveDerived, LiveDocument } from "@shared/live/ops";
import { assetBytesOf, projectDocumentPath, type ProjectOp } from "@shared/authority/project";
import { sameRecord } from "@/lib/live/inFlightRecords";
import type { TeamBefore } from "./teamUndo";

/**
 * Edits of this window's own, drawn the moment they are sent rather than when the server answers.
 *
 * ## Why this exists
 *
 * In a team project an edit is handed to the server and the document changes when its effect comes
 * back. That round trip shows: a field set in an inspector, a colour, a node, a variable flickered
 * back to what it was and then to what was typed. So every edit of every document except the story
 * (which keeps two copies of its own, see `StoryService.confirmedDocs`) is applied here as it goes
 * out, and the server's answer settles it:
 *
 * - **its effect comes back first in line** - the common case - and the screen already shows it, so
 *   nothing is applied again; the team's undo is shown what the document read before the edit;
 * - **anything else lands first** (somebody else's effect, or this window's own out of order): every
 *   edit still on its way is taken back, last first, the effect is applied to the server's copy as
 *   it ever was, and the edits still on their way are drawn over it again;
 * - **it is refused**: the same, without it - it leaves the screen, and the author is told.
 *
 * "Taken back" is the inverse the team's undo works out (`@/lib/live/inverse`), read immediately
 * after the edit was drawn, against exactly the document it will be applied to. An edit with no
 * inverse is still drawn; if it ever has to be taken back the window's copy is no longer the
 * server's, and the honest repair is the fresh start a divergence makes.
 *
 * ## What is never drawn early
 *
 * An operation whose effect is more than its own document: importing or replacing an asset's file
 * (the bytes travel separately and the service starts collecting them), deleting assets (it stops
 * their transfers, which no inverse restarts), and deleting a character or re-creating one with its
 * rows (it rewrites story rows too). Those still show when the server answers.
 *
 * Drawn in a microtask, not inside the call that sent it: the services hand an edit over from the
 * middle of their own mutators, and applying an effect re-entrantly there would land inside a setter
 * that is about to decide the edit was not made here.
 */
export type TeamEarlyPorts = {
    /** Apply one operation to the service that owns its document - the path every effect takes. */
    apply(document: LiveDocument, op: ProjectOp, derived?: LiveDerived): void;
    /** What taking `op` back will need, read immediately before it is applied (`TeamUndo.before`). */
    before(document: LiveDocument, op: ProjectOp): TeamBefore;
    /** The operation that takes `op` back, read immediately after it was applied - or null. */
    takeBack(document: LiveDocument, op: ProjectOp, derived: LiveDerived | undefined, before: TeamBefore): { op: ProjectOp; derived?: LiveDerived } | null;
    /** A pending edit was reapplied on a different baseline after another edit settled. */
    redrawn?(clientId: string, before: TeamBefore): void;
    /** This window's copy of a document could not be brought back to the server's. */
    diverged(detail: string): void;
};

type Early = {
    clientId: string;
    document: LiveDocument;
    op: ProjectOp;
    derived?: LiveDerived;
    /** Set once drawn: what the document read before it, and what takes it back. */
    drawn?: { before: TeamBefore; back: { op: ProjectOp; derived?: LiveDerived } | null };
};

/** Whether an operation on `document` may be drawn before the server answers. See the class comment. */
export function drawsEarly(document: LiveDocument, op: ProjectOp): boolean {
    if (document.doc === "story" || (document as { doc: string }).doc === "file") {
        return false;
    }
    switch (op.op) {
        case "delete-assets":
        case "delete-character":
            return false;
        case "create-character":
            return op.rebind === undefined;
        default:
            return assetBytesOf(op).length === 0;
    }
}

export class TeamEarlyEdits {
    /** Every edit sent and not yet answered, by document path, in the order they went out. */
    private readonly edits = new Map<string, Early[]>();
    private flushQueued = false;

    public constructor(private readonly ports: TeamEarlyPorts) {}

    /** Draw an edit that has just been sent. False when it is not one drawn early. */
    public show(document: LiveDocument, op: ProjectOp, derived: LiveDerived | undefined, clientId: string): boolean {
        const path = pathOf(document);
        if (path === null || !drawsEarly(document, op)) {
            return false;
        }
        const list = this.edits.get(path) ?? [];
        list.push({ clientId, document, op: structuredClone(op), ...(derived === undefined ? {} : { derived: structuredClone(derived) }) });
        this.edits.set(path, list);
        if (!this.flushQueued) {
            this.flushQueued = true;
            queueMicrotask(() => this.flush());
        }
        return true;
    }

    /** Whether any edit to `document` is still waiting for the server. */
    public has(document: LiveDocument): boolean {
        const path = pathOf(document);
        return path !== null && (this.edits.get(path)?.length ?? 0) > 0;
    }

    /**
     * An effect for `document` is landing. `land` applies it - unless it is called with what the
     * document read before it, which means it is on screen already and must not be applied again.
     */
    public land(document: LiveDocument, clientId: string | undefined, op: ProjectOp, derived: LiveDerived | undefined, land: (drawnBefore?: TeamBefore) => void): void {
        this.flush();
        const path = pathOf(document);
        const list = path === null ? undefined : this.edits.get(path);
        if (path === null || list === undefined || list.length === 0) {
            land();
            return;
        }
        const head = list[0];
        if (clientId !== undefined && head.clientId === clientId && head.drawn !== undefined && sameRecord(head.op, op) && sameRecord(head.derived ?? null, derived ?? null)) {
            list.shift();
            if (list.length === 0) this.edits.delete(path);
            land(head.drawn.before);
            return;
        }
        const rest = list.filter(edit => edit.clientId !== clientId);
        this.edits.delete(path);
        if (!this.takeBackAll(list)) {
            land();
            return;
        }
        land();
        this.redraw(path, rest);
    }

    /** One of this window's edits was refused. True when it was on screen and has been taken back. */
    public refuse(document: LiveDocument, clientId: string): boolean {
        this.flush();
        const path = pathOf(document);
        const list = path === null ? undefined : this.edits.get(path);
        const index = list?.findIndex(edit => edit.clientId === clientId) ?? -1;
        if (path === null || list === undefined || index < 0) {
            return false;
        }
        const wasDrawn = list[index].drawn !== undefined;
        const rest = list.filter((_, at) => at !== index);
        this.edits.delete(path);
        if (this.takeBackAll(list)) {
            this.redraw(path, rest);
        }
        return wasDrawn;
    }

    /** An edit sent again under a new id: it is settled by that id from now on. */
    public rekey(document: LiveDocument, from: string, to: string): void {
        const path = pathOf(document);
        const edit = path === null ? undefined : this.edits.get(path)?.find(candidate => candidate.clientId === from);
        if (edit !== undefined) edit.clientId = to;
    }

    /**
     * An edit the server holds without an effect of its own - it arrived inside a whole document put
     * up for it. It stays on screen as it is; nothing is applied and nothing is taken back.
     */
    public keep(document: LiveDocument, clientId: string): void {
        this.flush();
        const path = pathOf(document);
        const list = path === null ? undefined : this.edits.get(path);
        const index = list?.findIndex(edit => edit.clientId === clientId) ?? -1;
        if (path === null || list === undefined || index < 0) return;
        list.splice(index, 1);
        if (list.length === 0) this.edits.delete(path);
    }

    /** Forget every edit - the documents were just replaced, so none of them is on screen any more. */
    public clear(): void {
        this.edits.clear();
    }

    /** Draw every edit that was sent and not drawn yet. */
    private flush(): void {
        this.flushQueued = false;
        for (const [path, list] of this.edits) {
            const kept = list.filter(edit => edit.drawn !== undefined || this.draw(edit));
            if (kept.length === 0) this.edits.delete(path);
            else if (kept.length !== list.length) this.edits.set(path, kept);
        }
    }

    /** Apply one edit to the screen, noting what takes it back. False when it could not be drawn. */
    private draw(edit: Early, redraw = false): boolean {
        let before: TeamBefore;
        try {
            before = this.ports.before(edit.document, edit.op);
            this.ports.apply(edit.document, edit.op, edit.derived);
        } catch {
            // Not something this copy can draw; the server's answer settles it either way.
            return false;
        }
        let back: { op: ProjectOp; derived?: LiveDerived } | null = null;
        try {
            back = this.ports.takeBack(edit.document, edit.op, edit.derived, before);
        } catch {
            back = null;
        }
        edit.drawn = { before, back };
        if (redraw) this.ports.redrawn?.(edit.clientId, before);
        return true;
    }

    /** Take every drawn edit back off the screen, last first. False when one could not be. */
    private takeBackAll(list: readonly Early[]): boolean {
        for (let at = list.length - 1; at >= 0; at -= 1) {
            const drawn = list[at].drawn;
            if (drawn === undefined) continue;
            try {
                if (drawn.back === null) throw new Error(`${list[at].op.op} has no inverse to take it back with`);
                this.ports.apply(list[at].document, drawn.back.op, drawn.back.derived);
            } catch (error) {
                this.ports.diverged(error instanceof Error ? error.message : String(error));
                return false;
            }
        }
        return true;
    }

    /** Draw again, over the server's copy, the edits still on their way. */
    private redraw(path: string, rest: Early[]): void {
        const kept = rest.filter(edit => {
            edit.drawn = undefined;
            return this.draw(edit, true);
        });
        if (kept.length > 0) this.edits.set(path, kept);
    }
}

function pathOf(document: LiveDocument): string | null {
    try {
        return projectDocumentPath(document);
    } catch {
        return null;
    }
}
