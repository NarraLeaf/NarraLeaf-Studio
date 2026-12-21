/**
 * Characters that change what a reader sees without being seen themselves.
 *
 * A window that asks "may this be written?" is only worth its answer if the text on screen is the
 * text that gets written. Some characters break that without leaving a mark: a right-to-left
 * override reverses the letters after it, so `evil\u202Egnp.exe` reads as `evilexe.png`; a
 * zero-width space makes two different names look the same; a control character draws nothing at
 * all. This splits a text into what draws as itself and those characters, so the window can print
 * each of them as its code point where it stands.
 *
 * What counts: C0 and C1 controls other than tab and line feed, a carriage return that is not half
 * of a line ending, the bidirectional controls, the zero-width and invisible-operator characters,
 * the soft hyphen, the line and paragraph separators, the fillers that draw as nothing, and the tag
 * block. What does not: ordinary and full-width spaces, which a reader sees as spaces, and
 * variation selectors, which every emoji and many Japanese names carry.
 *
 * Pure. Comments in English per project convention.
 */

const HIDDEN = new RegExp(
    "\\r(?!\\n)"
    + "|[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F-\\u009F\\u00AD\\u034F\\u061C\\u115F\\u1160\\u180E"
    + "\\u200B-\\u200F\\u2028-\\u202E\\u2060-\\u206F\\u3164\\uFEFF\\uFFA0\\uFFF9-\\uFFFB]"
    + "|[\\u{E0000}-\\u{E007F}]",
    "gu",
);

/** A stretch of text that draws as itself, or one hidden character and how many times it repeats. */
export type TextSegment =
    | { kind: "text"; text: string }
    | { kind: "hidden"; codePoint: number; count: number };

/** `U+202E`, the way Unicode writes a code point. */
export function codePointLabel(codePoint: number): string {
    return `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * Split a text into the stretches that draw as themselves and the hidden characters between them.
 *
 * Joining the pieces back gives the text exactly: nothing is dropped or reordered. A run of the
 * same hidden character is one segment with a count, so a value padded with a million zero-width
 * spaces is one mark and not a million.
 */
export function splitHiddenCharacters(text: string): TextSegment[] {
    const segments: TextSegment[] = [];
    let from = 0;
    HIDDEN.lastIndex = 0;
    for (let match = HIDDEN.exec(text); match !== null; match = HIDDEN.exec(text)) {
        if (match.index > from) {
            segments.push({ kind: "text", text: text.slice(from, match.index) });
        }
        const codePoint = match[0].codePointAt(0)!;
        const last = segments[segments.length - 1];
        if (last && last.kind === "hidden" && last.codePoint === codePoint && match.index === from) {
            last.count += 1;
        } else {
            segments.push({ kind: "hidden", codePoint, count: 1 });
        }
        from = match.index + match[0].length;
    }
    if (from < text.length) {
        segments.push({ kind: "text", text: text.slice(from) });
    }
    return segments;
}
