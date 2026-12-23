import cascade from "./faceCascade.json";

/**
 * Finds a drawn face in a greyscale picture with a boosted cascade of local binary patterns: nagadomi's
 * `lbpcascade_animeface`, whose trained numbers are `faceCascade.json` (provenance and licence in
 * `resources/ml/head-detect/`).
 *
 * This is OpenCV's `detectMultiScale` in the amount of it one small detector needs, so Studio carries
 * neither OpenCV nor an inference runtime for it. Pure: no canvas, no DOM.
 */

/** Growth between two sizes of face looked for. */
const SCALE_STEP = 1.1;
/** How many overlapping windows have to agree before they count as a face. */
const MIN_NEIGHBOURS = 3;
/** How far apart, as a share of the smaller window, two windows may be and still be one face. */
const GROUP_TOLERANCE = 0.2;

/** Tilts tried when no upright face is found, in degrees: the cascade itself only knows upright ones. */
const TILTS = [-18, 18, -34, 34];

const WINDOW = cascade.window;

type Weak = { x: number; y: number; w: number; h: number; pass: number; fail: number; subset: Int32Array };

const STAGES: { threshold: number; weak: Weak[] }[] = cascade.stages.map(stage => ({
    threshold: stage.threshold,
    weak: stage.weak.map(([feature, pass, fail, ...subset]) => {
        const [x, y, w, h] = cascade.features[feature];
        return { x, y, w, h, pass, fail, subset: Int32Array.from(subset) };
    }),
}));

/** A square around a face, brow to chin, in the picture's pixels. `votes` is how many windows agreed. */
export type FaceBox = { x: number; y: number; size: number; votes: number };

type Hit = { x: number; y: number; size: number };

/** The face most windows agree on, or null when none is found. `grey` is one byte a pixel, row by row. */
export function findFace(grey: Uint8Array, width: number, height: number): FaceBox | null {
    const picture = equalize(grey);
    const upright = search(picture, width, height);
    if (upright) {
        return upright;
    }
    for (const degrees of TILTS) {
        const face = search(tilt(picture, width, height, degrees), width, height);
        if (face) {
            return tiltBack(face, width, height, degrees);
        }
    }
    return null;
}

function search(picture: Uint8Array, width: number, height: number): FaceBox | null {
    const hits: Hit[] = [];
    for (let scale = 1; Math.min(width, height) / scale >= WINDOW + 1; scale *= SCALE_STEP) {
        scan(picture, width, height, scale, hits);
    }
    return bestGroup(hits);
}

/** Spread the greys over the whole range, as the cascade's training pictures were. */
function equalize(grey: Uint8Array): Uint8Array {
    const counts = new Uint32Array(256);
    for (const value of grey) counts[value]++;
    let first = 0;
    while (first < 255 && counts[first] === 0) first++;
    const spread = grey.length - counts[first];
    if (spread <= 0) {
        return grey;
    }
    const table = new Uint8Array(256);
    let sum = 0;
    for (let value = first + 1; value < 256; value++) {
        sum += counts[value];
        table[value] = Math.round((sum * 255) / spread);
    }
    return grey.map(value => table[value]);
}

/** The picture turned about its middle, on white. Corners that leave it are lost, which a head seldom is. */
function tilt(picture: Uint8Array, width: number, height: number, degrees: number): Uint8Array {
    const turned = new Uint8Array(picture.length).fill(255);
    const cos = Math.cos((degrees * Math.PI) / 180), sin = Math.sin((degrees * Math.PI) / 180);
    const cx = (width - 1) / 2, cy = (height - 1) / 2;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const fromX = Math.round(cx + (x - cx) * cos - (y - cy) * sin);
            const fromY = Math.round(cy + (x - cx) * sin + (y - cy) * cos);
            if (fromX >= 0 && fromX < width && fromY >= 0 && fromY < height) {
                turned[y * width + x] = picture[fromY * width + fromX];
            }
        }
    }
    return turned;
}

/** Where a face found in a turned picture is in the picture itself, as an upright square. */
function tiltBack(face: FaceBox, width: number, height: number, degrees: number): FaceBox {
    const cos = Math.cos((degrees * Math.PI) / 180), sin = Math.sin((degrees * Math.PI) / 180);
    const cx = (width - 1) / 2, cy = (height - 1) / 2;
    const dx = face.x + face.size / 2 - cx, dy = face.y + face.size / 2 - cy;
    return { ...face, x: cx + dx * cos - dy * sin - face.size / 2, y: cy + dx * sin + dy * cos - face.size / 2 };
}

function scan(picture: Uint8Array, width: number, height: number, scale: number, hits: Hit[]): void {
    const w = Math.floor(width / scale), h = Math.floor(height / scale);
    const stride = w + 1;
    const sums = integral(picture, width, height, w, h);
    // Neighbouring windows of a small face differ too little to look at every one.
    const step = scale > 2 ? 1 : 2;
    for (let y = 0; y + WINDOW <= h; y += step) {
        for (let x = 0; x + WINDOW <= w; x += step) {
            if (isFace(sums, stride, y * stride + x)) {
                hits.push({ x: x * scale, y: y * scale, size: WINDOW * scale });
            }
        }
    }
}

/** Summed-area table of the picture resampled to `w` x `h`, with a zero row and column in front. */
function integral(picture: Uint8Array, width: number, height: number, w: number, h: number): Int32Array {
    const stride = w + 1;
    const sums = new Int32Array(stride * (h + 1));
    const left = new Int32Array(w), right = new Int32Array(w), share = new Float32Array(w);
    for (let x = 0; x < w; x++) {
        const at = Math.max(0, ((x + 0.5) * width) / w - 0.5);
        left[x] = Math.floor(at);
        right[x] = Math.min(width - 1, left[x] + 1);
        share[x] = at - left[x];
    }
    for (let y = 0; y < h; y++) {
        const at = Math.max(0, ((y + 0.5) * height) / h - 0.5);
        const upper = Math.floor(at) * width;
        const lower = Math.min(height - 1, Math.floor(at) + 1) * width;
        const down = at - Math.floor(at);
        let row = 0;
        for (let x = 0; x < w; x++) {
            const top = picture[upper + left[x]] * (1 - share[x]) + picture[upper + right[x]] * share[x];
            const bottom = picture[lower + left[x]] * (1 - share[x]) + picture[lower + right[x]] * share[x];
            row += Math.round(top * (1 - down) + bottom * down);
            sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
        }
    }
    return sums;
}

function isFace(sums: Int32Array, stride: number, origin: number): boolean {
    for (const stage of STAGES) {
        let score = 0;
        for (const weak of stage.weak) {
            const code = pattern(sums, stride, origin, weak);
            score += (weak.subset[code >> 5] >> (code & 31)) & 1 ? weak.pass : weak.fail;
        }
        if (score < stage.threshold) {
            return false;
        }
    }
    return true;
}

/** The local binary pattern of a feature: which of the eight cells around the middle one are as bright. */
function pattern(sums: Int32Array, stride: number, origin: number, { x, y, w, h }: Weak): number {
    const r0 = origin + y * stride + x, r1 = r0 + h * stride, r2 = r1 + h * stride, r3 = r2 + h * stride;
    const w2 = w * 2, w3 = w * 3;
    const cell = (top: number, bottom: number, from: number, to: number) =>
        sums[bottom + to] - sums[bottom + from] - sums[top + to] + sums[top + from];
    const middle = cell(r1, r2, w, w2);
    return (cell(r0, r1, 0, w) >= middle ? 128 : 0)
        | (cell(r0, r1, w, w2) >= middle ? 64 : 0)
        | (cell(r0, r1, w2, w3) >= middle ? 32 : 0)
        | (cell(r1, r2, w2, w3) >= middle ? 16 : 0)
        | (cell(r2, r3, w2, w3) >= middle ? 8 : 0)
        | (cell(r2, r3, w, w2) >= middle ? 4 : 0)
        | (cell(r2, r3, 0, w) >= middle ? 2 : 0)
        | (cell(r1, r2, 0, w) >= middle ? 1 : 0);
}

function bestGroup(hits: readonly Hit[]): FaceBox | null {
    const groups: { x: number; y: number; size: number; votes: number }[] = [];
    for (const hit of hits) {
        const group = groups.find(({ x, y, size, votes }) => {
            const reach = Math.min(size / votes, hit.size) * GROUP_TOLERANCE;
            return Math.abs(x / votes - hit.x) < reach
                && Math.abs(y / votes - hit.y) < reach
                && Math.abs((x + size) / votes - hit.x - hit.size) < reach;
        });
        if (group) {
            group.x += hit.x;
            group.y += hit.y;
            group.size += hit.size;
            group.votes++;
        } else {
            groups.push({ ...hit, votes: 1 });
        }
    }
    let best: FaceBox | null = null;
    for (const { x, y, size, votes } of groups) {
        if (votes >= MIN_NEIGHBOURS && votes > (best?.votes ?? 0)) {
            best = { x: x / votes, y: y / votes, size: size / votes, votes };
        }
    }
    return best;
}
