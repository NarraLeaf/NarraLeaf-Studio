import { useEffect, useState } from "react";

import { teamCall } from "@/lib/team/teamCall";
import type { TeamDocConflict } from "@/lib/workspace/services/teamDocs/teamDocSync";

/**
 * The team's side of an offline edit the server would not take: who changed the same thing.
 *
 * A conflict says what the author wrote and nothing about the other side, which is the half they
 * need to choose. What the project holds there now is read from the open documents; who put it
 * there is in the server's log of edits, read here once per set of conflicts.
 */

/** How far back the log is read. A conflict comes from what happened while the author was offline. */
const LOG_REACH = 2000;
const LOG_PAGES = 10;

/** One edit in the server's log, as far as this reads it. */
export interface LoggedEdit {
    by: string;
    document: unknown;
    op: unknown;
}

/** The rows a story edit is about, or its scene where it is about the scene itself. */
export function conflictIds(conflict: TeamDocConflict): string[] {
    if (conflict.kind === "file") return [];
    const op = conflict.op as unknown as Record<string, unknown>;
    const rows: string[] = [];
    const add = (value: unknown) => {
        if (typeof value === "string") rows.push(value);
        else if (Array.isArray(value)) value.forEach(add);
    };
    add(op["blockId"]);
    add(op["blockIds"]);
    for (const list of [op["edits"], op["moves"]]) {
        if (Array.isArray(list)) {
            for (const entry of list as Array<Record<string, unknown>>) {
                add(entry["blockId"]);
                add(entry["blockIds"]);
            }
        }
    }
    if (rows.length > 0) return rows;
    add(op["sceneId"]);
    return rows;
}

function touches(edit: LoggedEdit, conflict: TeamDocConflict): boolean {
    if (typeof edit.document !== "object" || edit.document === null) return false;
    const document = edit.document as Record<string, unknown>;
    if (conflict.kind === "file") return document["doc"] === "file" && document["path"] === conflict.path;
    if (document["doc"] !== "story" || document["storyId"] !== conflict.storyId) return false;
    const ids = conflictIds(conflict);
    if (ids.length === 0) return true;
    const op = JSON.stringify(edit.op) ?? "";
    return ids.some(id => op.includes(id));
}

/** Who changed what each conflict is about last, by the conflict's place in the list. Oldest edit first. */
export function conflictAuthors(conflicts: readonly TeamDocConflict[], edits: readonly LoggedEdit[], me: string | undefined): (string | null)[] {
    return conflicts.map(conflict => {
        for (let index = edits.length - 1; index >= 0; index -= 1) {
            const edit = edits[index]!;
            if (edit.by !== me && touches(edit, conflict)) return edit.by;
        }
        return null;
    });
}

export function useConflictAuthors(
    target: { remoteOrigin: string; project: string } | null,
    conflicts: readonly TeamDocConflict[],
    seq: number,
    me: string | undefined,
): (string | null)[] {
    const [authors, setAuthors] = useState<(string | null)[]>([]);
    const remoteOrigin = target?.remoteOrigin ?? null;
    const project = target?.project ?? null;
    useEffect(() => {
        setAuthors([]);
        if (remoteOrigin === null || project === null || conflicts.length === 0) return;
        let alive = true;
        void (async () => {
            const edits: LoggedEdit[] = [];
            let after = Math.max(0, seq - LOG_REACH);
            for (let page = 0; page < LOG_PAGES; page += 1) {
                const answer = await teamCall(remoteOrigin, "doc.effects", { project, after }).catch(() => null);
                if (!alive || answer === null || !answer.ok) break;
                const read = answer.value as { effects?: Array<LoggedEdit & { seq?: number }>; more?: boolean };
                const list = Array.isArray(read.effects) ? read.effects : [];
                edits.push(...list);
                const last = list.at(-1)?.seq;
                if (read.more !== true || typeof last !== "number") break;
                after = last;
            }
            if (alive) setAuthors(conflictAuthors(conflicts, edits, me));
        })();
        return () => { alive = false; };
        // Read once for a set of conflicts: later edits are not what these collided with.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [remoteOrigin, project, conflicts, me]);
    return authors;
}
