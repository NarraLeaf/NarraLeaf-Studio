import type { StoryInlineImage } from "@shared/types/story";

/** Default image height relative to the surrounding dialogue text. */
export const STORY_INLINE_IMAGE_DEFAULT_HEIGHT_EM = 1.25;
export const STORY_INLINE_IMAGE_MIN_HEIGHT_EM = 0.5;
export const STORY_INLINE_IMAGE_MAX_HEIGHT_EM = 4;

/** The single character a custom image word carries as its engine text. */
export const STORY_INLINE_IMAGE_WORD_TEXT = "\uFFFC";

export function clampInlineImageHeight(value: unknown): number | undefined {
    const numeric = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(numeric)) {
        return undefined;
    }
    const rounded = Math.round(numeric * 100) / 100;
    return Math.min(STORY_INLINE_IMAGE_MAX_HEIGHT_EM, Math.max(STORY_INLINE_IMAGE_MIN_HEIGHT_EM, rounded));
}

/**
 * An inline image in the one shape documents store, or `undefined` when it names no asset.
 * The height is omitted at its default so a freshly inserted image compares as one shape.
 */
export function cleanStoryInlineImage(image: unknown): StoryInlineImage | undefined {
    if (!image || typeof image !== "object") {
        return undefined;
    }
    const record = image as { assetId?: unknown; alt?: unknown; heightEm?: unknown };
    const assetId = typeof record.assetId === "string" ? record.assetId.trim() : "";
    if (!assetId) {
        return undefined;
    }
    const alt = typeof record.alt === "string" ? record.alt.trim() : "";
    const heightEm = clampInlineImageHeight(record.heightEm);
    return {
        assetId,
        ...(alt ? { alt } : {}),
        ...(heightEm !== undefined && heightEm !== STORY_INLINE_IMAGE_DEFAULT_HEIGHT_EM ? { heightEm } : {}),
    };
}

/** The word's text for the engine's typewriter, backlog and read-text record. */
export function inlineImageWordText(): string {
    return STORY_INLINE_IMAGE_WORD_TEXT;
}
