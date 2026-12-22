import type { PortraitCrop } from "./types";
import { findFace, type FaceBox } from "./faceCascade";

/**
 * From a sprite's pixels to the avatar framing for its head: the face is found by the cascade
 * (`faceCascade.ts`), and how far the head reaches above it is read off the sprite's own outline.
 *
 * Pure, so it is tested on plain pixel arrays; `headDetector.ts` draws the layers.
 */

/** Longest edge a sprite is looked at in. A face under 24 pixels of it is not found. */
export const HEAD_DETECT_INPUT_PX = 640;

/** Room left around a head box when it becomes an avatar, as a factor of its longer side. */
export const HEAD_FRAME_PADDING = 1.12;

/** The face box ends a little under the chin; this much of its size is given back. */
const UNDER_CHIN = 0.1;
/** Height of a head, in faces, where the outline does not say: a picture with a background. */
const HEAD_IN_FACES = 1.55;
/** The outline is believed between these: under it is a face cut by the picture's edge, over it a hat, a raised arm or no outline at all. */
const HEAD_IN_FACES_MIN = 1.15;
const HEAD_IN_FACES_MAX = 2.2;
/** Half the width, in faces, of the column above the face the outline is read in. */
const CROWN_HALF_WIDTH = 0.25;
/** Below this alpha a pixel is background. */
const ALPHA_THRESHOLD = 32;

/** A detected head, in the picture's own pixels. */
export type HeadBox = { x0: number; y0: number; x1: number; y1: number };

/** The head in a picture of RGBA pixels, transparent areas read as white, or null when no face is found. */
export function findHead(rgba: ArrayLike<number>, width: number, height: number): HeadBox | null {
    const grey = new Uint8Array(width * height);
    for (let index = 0; index < grey.length; index++) {
        const at = index * 4;
        const alpha = rgba[at + 3] / 255;
        const luma = 0.299 * rgba[at] + 0.587 * rgba[at + 1] + 0.114 * rgba[at + 2];
        grey[index] = Math.round(luma * alpha + 255 * (1 - alpha));
    }
    const face = findFace(grey, width, height);
    return face ? headAround(face, rgba, width, height) : null;
}

/**
 * The head a face belongs to: down to the chin, up to where the figure ends above it, and as wide as
 * it is tall. Hair and ornaments make that reach differ a lot from one style to the next, so it is
 * measured where the picture is transparent and a usual proportion where it is not.
 */
export function headAround(face: FaceBox, rgba: ArrayLike<number>, width: number, height: number): HeadBox {
    const cx = face.x + face.size / 2;
    const chin = face.y + face.size * (1 - UNDER_CHIN);
    const from = Math.max(0, Math.round(cx - face.size * CROWN_HALF_WIDTH));
    const to = Math.min(width - 1, Math.round(cx + face.size * CROWN_HALF_WIDTH));
    let crown = Math.min(height - 1, Math.max(0, Math.round(face.y + face.size / 2)));
    const drawn = (y: number) => {
        for (let x = from; x <= to; x++) {
            if (rgba[(y * width + x) * 4 + 3] >= ALPHA_THRESHOLD) return true;
        }
        return false;
    };
    while (crown > 0 && drawn(crown - 1)) crown--;
    const reach = (chin - crown) / face.size;
    const tall = face.size * (reach >= HEAD_IN_FACES_MIN && reach <= HEAD_IN_FACES_MAX ? reach : HEAD_IN_FACES);
    return { x0: cx - tall / 2, y0: chin - tall, x1: cx + tall / 2, y1: chin };
}

/**
 * The avatar framing for a head: a square on the box's longer side with {@link HEAD_FRAME_PADDING}
 * around it, kept inside the picture, normalised the way every portrait crop is.
 *
 * Square in the picture's pixels because that is what the bake letterboxes into and what the
 * author's own drag produces; normalised, `w` and `h` therefore differ unless the picture is square.
 */
export function headFrame(head: HeadBox, width: number, height: number, padding = HEAD_FRAME_PADDING): PortraitCrop {
    const cx = (head.x0 + head.x1) / 2;
    const cy = (head.y0 + head.y1) / 2;
    const size = Math.min(Math.max(head.x1 - head.x0, head.y1 - head.y0) * padding, width, height);
    const x = Math.min(Math.max(cx - size / 2, 0), width - size);
    const y = Math.min(Math.max(cy - size / 2, 0), height - size);
    return { x: x / width, y: y / height, w: size / width, h: size / height };
}
