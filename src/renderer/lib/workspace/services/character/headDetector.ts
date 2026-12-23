import type { PortraitCrop } from "./types";
import { findHead, headFrame, HEAD_DETECT_INPUT_PX } from "./headDetection";

/**
 * Head detection on decoded layers, in the workspace window.
 *
 * Only ever on an author's or an agent's action - the Auto-frame buttons, adding or replacing art in
 * the character editor, Apply standard framing, and `character_avatars_autoframe`. The avatar bake
 * that runs by itself keeps the silhouette heuristic (`lib/utils/headCrop.ts`).
 *
 * On this thread: a picture takes a fraction of a second, and a batch yields between pictures (see
 * `avatarAutoFrame.ts`).
 */

/**
 * Locate the head in a stack of layers drawn centred on one another (the rule the engine and the
 * bake composite by), and return the avatar framing for it - normalised to the composite - or null
 * when no face is found.
 *
 * The layers are drawn straight at the size they are looked at in, so a 4000-pixel sprite never
 * becomes a full-size canvas here.
 */
export async function detectHeadFrame(layers: readonly ImageBitmap[]): Promise<PortraitCrop | null> {
    if (layers.length === 0) {
        return null;
    }
    const width = Math.max(...layers.map(layer => layer.width));
    const height = Math.max(...layers.map(layer => layer.height));
    const scale = HEAD_DETECT_INPUT_PX / Math.max(width, height);
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
        throw new Error("No 2D canvas for the head detector.");
    }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    for (const layer of layers) {
        context.drawImage(
            layer,
            ((width - layer.width) / 2) * scale,
            ((height - layer.height) / 2) * scale,
            layer.width * scale,
            layer.height * scale,
        );
    }
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const head = findHead(pixels, canvas.width, canvas.height);
    return head ? headFrame(head, canvas.width, canvas.height) : null;
}
