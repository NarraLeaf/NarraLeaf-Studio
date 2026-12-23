/**
 * The row anchors of a story text, told apart from what the author wrote.
 *
 * A story handed to an agent as text ends each row with `⟦4f2a91c0⟧`: the row's identity, which
 * the agent sends back so the row keeps its translations and its save anchors. In a change put to
 * the author it is noise at the end of every line. This finds those anchors so the window can print
 * them in a quieter tone and leave the lines readable.
 *
 * It only ever lowers the tone of an id and the two brackets around it, and every character stays
 * on screen. What may be quietened is kept narrow on purpose, since this text comes from the
 * program asking for approval:
 *
 *  - the anchor is the last thing on its line, after which only spaces and tabs may stand, the way
 *    the story format itself reads one (`splitAnchor` in `lib/story-cli/dsl/shapes.ts`);
 *  - its opening bracket is not escaped;
 *  - what it holds starts with an id: digits, or eight or more characters of a block id. A word in
 *    brackets is not an anchor and prints at full strength;
 *  - a flag after the id (`⟦4f2a91c0 disabled⟧`) changes what the row does, so the flag prints at
 *    full strength between the quiet id and the quiet closing bracket.
 *
 * Pure. Comments in English per project convention.
 */

/** The story format's anchor brackets. Pinned to `ANCHOR_OPEN` and `ANCHOR_CLOSE` by the test. */
export const ROW_ANCHOR_OPEN = "⟦";
export const ROW_ANCHOR_CLOSE = "⟧";

/** A stretch that prints as it is, or a part of a row anchor that prints quietly. */
export type AnchorSegment = { kind: "text" | "anchor"; text: string };

/** Spaces and tabs at the end of a line, and the carriage return of a CRLF ending. */
const LINE_TAIL = /[ \t]*\r?$/;

/** An id, then any flags, with nothing else between the brackets. */
const ANCHOR_INSIDE = /^([ \t]*(?:\d+|[0-9a-f]{8}[0-9a-f-]{0,28}))((?:[ \t]+[a-z]+)*[ \t]*)$/;

function isEscaped(text: string, index: number): boolean {
    let slashes = 0;
    for (let i = index - 1; i >= 0 && text[i] === "\\"; i -= 1) {
        slashes += 1;
    }
    return slashes % 2 === 1;
}

/**
 * Split a text into what prints as it is and the row anchors that print quietly.
 *
 * Joining the pieces back gives the text exactly. Neighbouring pieces of the same kind are one
 * piece, so a line break stays in the same piece as the carriage return before it.
 */
export function splitRowAnchors(text: string): AnchorSegment[] {
    const segments: AnchorSegment[] = [];
    const push = (kind: AnchorSegment["kind"], piece: string) => {
        if (piece.length === 0) {
            return;
        }
        const last = segments[segments.length - 1];
        if (last && last.kind === kind) {
            last.text += piece;
        } else {
            segments.push({ kind, text: piece });
        }
    };

    // Nothing to look for in most arguments, and the answer is then the text as one piece.
    if (!text.includes(ROW_ANCHOR_CLOSE)) {
        push("text", text);
        return segments;
    }

    const lines = text.split("\n");
    lines.forEach((line, index) => {
        const lineEnd = index < lines.length - 1 ? "\n" : "";
        const end = line.length - LINE_TAIL.exec(line)![0].length;
        const open = end > 0 && line[end - 1] === ROW_ANCHOR_CLOSE ? line.lastIndexOf(ROW_ANCHOR_OPEN, end - 1) : -1;
        const inside = open >= 0 && !isEscaped(line, open)
            ? ANCHOR_INSIDE.exec(line.slice(open + ROW_ANCHOR_OPEN.length, end - ROW_ANCHOR_CLOSE.length))
            : null;
        if (!inside) {
            push("text", line + lineEnd);
            return;
        }
        const idEnd = open + ROW_ANCHOR_OPEN.length + inside[1].length;
        const flags = inside[2];
        push("text", line.slice(0, open));
        push("anchor", line.slice(open, idEnd));
        // Spaces alone are part of the anchor; a flag is something the author should read.
        push(flags.trim().length > 0 ? "text" : "anchor", flags);
        push("anchor", ROW_ANCHOR_CLOSE);
        push("text", line.slice(end) + lineEnd);
    });
    return segments;
}
