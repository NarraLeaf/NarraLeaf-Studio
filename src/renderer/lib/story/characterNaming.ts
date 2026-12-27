/**
 * Which characters a spelling in a story line names.
 *
 * A character answers to its own name and to its aliases (`profile.nicknames`), and names come
 * first: a spelling that is somebody's name never reaches another character through an alias. Two
 * characters sharing an alias are both returned, and the caller says so instead of picking one.
 */

import type { Character } from "@/lib/workspace/services/character/Character";

const foldCase = (text: string): string => text.trim().toLowerCase();

export function charactersNamed(
    characters: readonly Character[],
    spelling: string,
    fold: (text: string) => string = foldCase,
): Character[] {
    const key = fold(spelling);
    if (!key) {
        return [];
    }
    const named = characters.filter(character => fold(character.profile.getName()) === key);
    return named.length > 0
        ? named
        : characters.filter(character => character.profile.getNicknames().some(alias => fold(alias) === key));
}

/**
 * The one character a speaker label belongs to, or null when nobody or several answer to it.
 *
 * Two characters with the same *name* are the first of them, as a line typed with that name has
 * always been; a shared alias is nobody's.
 */
export function speakerNamed(
    characters: readonly Character[],
    spelling: string,
    fold: (text: string) => string = foldCase,
): Character | null {
    const found = charactersNamed(characters, spelling, fold);
    const byName = found.length > 0 && fold(found[0].profile.getName()) === fold(spelling);
    return found.length === 1 || byName ? found[0] : null;
}
