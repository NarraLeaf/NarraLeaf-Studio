export type FloatingToolbarPosition = {
    left: number;
    /** The bar's lower edge: it is drawn upward from here. */
    top: number;
};

const DEFAULT_FLOATING_TOOLBAR_TOP_GAP = 8;
const DEFAULT_FLOATING_TOOLBAR_MIN_TOP = 34;
const FLOATING_TOOLBAR_MIN_LEFT = 4;
/** Below the element, clear of the size label that sits there. */
const FLOATING_TOOLBAR_BELOW_GAP = 34;
/** Beside the element, clear of the zone its corner turns from. */
const FLOATING_TOOLBAR_SIDE_GAP = 24;

type PointLike = Pick<DOMRect, "left" | "top">;
type RectLike = Pick<DOMRect, "left" | "top" | "width" | "height">;

/**
 * Where the bar of a selected element goes: over its top-left corner, unless that would cover one of
 * the elements beside it and another side would not. A small element in a column - the marker beside
 * a menu's current entry - had its bar over the entries above it.
 *
 * `neighbours` and the rest are in one coordinate space; an element that holds the target inside it,
 * a backdrop, is nothing the bar could avoid and is not counted.
 */
export function resolveFloatingToolbarPosition(input: {
    targetRect: RectLike;
    surfaceRect: PointLike & Partial<Pick<DOMRect, "width" | "height">>;
    toolbar?: { width: number; height: number };
    neighbours?: readonly RectLike[];
    gap?: number;
    minTop?: number;
}): FloatingToolbarPosition {
    const gap = input.gap ?? DEFAULT_FLOATING_TOOLBAR_TOP_GAP;
    const minTop = input.minTop ?? DEFAULT_FLOATING_TOOLBAR_MIN_TOP;
    const { targetRect: target, surfaceRect: surface, toolbar } = input;
    const left = target.left - surface.left;
    const top = target.top - surface.top;
    // Kept on the canvas: an element running off its left edge took the bar off screen with it.
    const keptLeft = Math.max(FLOATING_TOOLBAR_MIN_LEFT, left);
    const above = { left: keptLeft, top: Math.max(minTop, top - gap) };
    if (!toolbar || toolbar.width === 0 || !input.neighbours?.length) {
        return above;
    }
    const obstacles = input.neighbours.filter(rect => !contains(rect, target));
    const covers = (at: FloatingToolbarPosition) => obstacles.some(rect => overlaps(rect, {
        left: at.left + surface.left,
        top: at.top - toolbar.height + surface.top,
        width: toolbar.width,
        height: toolbar.height,
    }));
    const fits = (at: FloatingToolbarPosition) =>
        at.top - toolbar.height >= 0
        && (surface.height === undefined || at.top <= surface.height)
        && (surface.width === undefined || at.left + toolbar.width <= surface.width);
    if (!covers(above)) {
        return above;
    }
    const alternatives = [
        { left: left + target.width + FLOATING_TOOLBAR_SIDE_GAP, top: top + target.height / 2 + toolbar.height / 2 },
        { left: keptLeft, top: top + target.height + FLOATING_TOOLBAR_BELOW_GAP + toolbar.height },
    ];
    return alternatives.find(at => fits(at) && !covers(at)) ?? above;
}

function overlaps(a: RectLike, b: RectLike): boolean {
    return a.width > 0 && a.height > 0
        && a.left < b.left + b.width && b.left < a.left + a.width
        && a.top < b.top + b.height && b.top < a.top + a.height;
}

function contains(outer: RectLike, inner: RectLike): boolean {
    return outer.left <= inner.left && outer.top <= inner.top
        && outer.left + outer.width >= inner.left + inner.width
        && outer.top + outer.height >= inner.top + inner.height;
}
