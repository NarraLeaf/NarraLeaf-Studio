import path from "path";
import { fileURLToPath } from "url";

/**
 * The local files a Dev Mode window loads by `file:` address.
 *
 * A preview's page is a `file:` document, as every Studio window's is, and to Chromium that makes
 * every file on the machine one the page may ask for by address. For a window whose page is
 * Studio's alone that reach is never used. A preview's page also runs the game - and a shipped
 * game is served from its own scheme and cannot name a local file at all.
 *
 * A preview loads two things this way: its own page, and the author's scripts, which the compile
 * step writes under the project and names by `file:` URL because that is what the page's policy
 * admits (see `scriptRuntime.ts`). Everything else it shows arrives over `app://`.
 */
export type PreviewLocalFiles = {
    /** Loaded by exact path: the preview's own page. */
    files: readonly string[];
    /** Loaded by being inside: where the author's compiled scripts are written. */
    directories: readonly string[];
};

/** Where a Dev Mode run writes the author's compiled scripts, and loads them from. */
export function devModeScriptDirectory(projectPath: string): string {
    return path.join(projectPath, ".nlstudio", "dev-mode", "scripts");
}

/**
 * The path a `file:` address names, or null when it names none that can be told.
 *
 * Node's reading rather than a hand-made one: it refuses an address whose path hides a separator
 * in an escape, which is the spelling that would read as one path here and another to the loader.
 * An address with a host comes back as a network path, which is inside nothing a preview may load.
 */
export function localFilePathOf(address: string): string | null {
    try {
        const url = new URL(address);
        return url.protocol === "file:" ? path.resolve(fileURLToPath(url)) : null;
    } catch {
        return null;
    }
}

/** Whether `target`, a resolved path, is one of the files or inside one of the directories. */
export function isLocalPathOpenToPreview(
    target: string,
    scope: PreviewLocalFiles,
    foldCase: boolean = process.platform === "win32",
): boolean {
    const spell = (value: string) => {
        const resolved = path.resolve(value);
        return foldCase ? resolved.toLowerCase() : resolved;
    };
    const wanted = spell(target);
    return scope.files.some(file => spell(file) === wanted)
        || scope.directories.some(directory => wanted.startsWith(spell(directory) + path.sep));
}
