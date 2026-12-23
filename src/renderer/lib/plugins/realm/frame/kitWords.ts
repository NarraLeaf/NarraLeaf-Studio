/**
 * The words Studio's own components say, as a plugin frame has them.
 *
 * The components bundled into a frame (`ui.tsx`) import `translate` from Studio's `@/lib/i18n`,
 * which is the editor's whole catalogue in every language. The frame build points that import
 * here instead (project/build/pluginFrame.js), and Studio sends the handful of sentences those
 * components actually use, already in the editor's language. See `RealmMirror.kitWords`.
 */

let words: Record<string, string> = {};

export function setKitWords(next: Record<string, string>): void {
    words = { ...next };
}

export function translate(key: string): string {
    return words[key] ?? "";
}
