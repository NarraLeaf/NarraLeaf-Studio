/**
 * What a patch or a DLC file says about itself: a name for logs, its place among its siblings, and
 * the variant it was exported for. The game reads it back in `runtime/main/runtimeResources.ts`.
 */
export interface LayerDescriptorInput {
    /** The name the author gave in the dialog, if any. */
    name?: string;
    /** Zero is what the reader assumes, so it is left unsaid. */
    order?: number;
    /** The DLC record this file is for, or null for an ordinary patch. */
    dlc: { id: string; name?: string } | null;
    /** The variant the file was sealed under. */
    appTagId: string;
}

export function layerDescriptor(input: LayerDescriptorInput): Record<string, unknown> {
    // A DLC's own name when the dialog offers none: the author already wrote one on the record,
    // and it is what the game's log and the player's folder both want.
    const name = input.name?.trim() || input.dlc?.name;
    const order = Number.isInteger(input.order) ? Math.trunc(input.order as number) : 0;
    return {
        ...(name ? { name } : {}),
        ...(order !== 0 ? { order } : {}),
        // The variant, taken from the tag the file was actually sealed under. A DLC states it
        // beside its id; an ordinary patch states it at the top level.
        ...(input.dlc
            ? { dlc: { id: input.dlc.id, attachTo: input.appTagId } }
            : { attachTo: input.appTagId }),
    };
}
