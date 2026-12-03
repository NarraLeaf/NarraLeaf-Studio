/**
 * Edits a text tab could not write before it closed, kept for this session so reopening the file
 * brings them back.
 *
 * Studio has no "save your changes?" on closing a tab: a text tab writes on a timer and again as it
 * closes. Two states make that write impossible - a file decoded with characters it could not read
 * (an automatic write must never overwrite bytes it could not read) and a frozen workspace - and a
 * write can also simply fail. Closing such a tab used to drop the buffer without a word. Now the
 * buffer is held here, the author is told, and the next tab opened on that asset starts from it.
 *
 * In memory only, and keyed by asset id: it bridges a close and a reopen in one session, which is
 * the slip it exists for. It is not a recovery store.
 */
const held = new Map<string, string>();

export function holdUnsavedText(assetId: string, text: string): void {
    held.set(assetId, text);
}

/** The held buffer for this asset, removed as it is taken; undefined when there is none. */
export function takeUnsavedText(assetId: string): string | undefined {
    const text = held.get(assetId);
    held.delete(assetId);
    return text;
}
