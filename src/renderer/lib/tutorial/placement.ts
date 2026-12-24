export type OverlayRect = {
    left: number;
    top: number;
    width: number;
    height: number;
};

export type OverlaySize = {
    width: number;
    height: number;
};

const CARD_GAP = 14;
const VIEWPORT_MARGIN = 12;

function clamp(value: number, min: number, max: number): number {
    if (max < min) {
        return min;
    }
    return Math.min(max, Math.max(min, value));
}

function overflow(candidate: { left: number; top: number }, card: OverlaySize, viewport: OverlaySize): number {
    const right = candidate.left + card.width;
    const bottom = candidate.top + card.height;
    return Math.max(0, VIEWPORT_MARGIN - candidate.left)
        + Math.max(0, VIEWPORT_MARGIN - candidate.top)
        + Math.max(0, right - (viewport.width - VIEWPORT_MARGIN))
        + Math.max(0, bottom - (viewport.height - VIEWPORT_MARGIN));
}

/**
 * Place the explanation card next to the spotlighted target without leaving the viewport.
 *
 * Tries below, above, right and left in that order. When none fits beside a target that fills most
 * of a small window, the least-overflowing side wins and the card is clamped to the viewport.
 */
export function placeTutorialCard(
    target: OverlayRect | null,
    card: OverlaySize,
    viewport: OverlaySize,
    topInset: number = 0,
): { left: number; top: number } {
    const minTop = VIEWPORT_MARGIN + Math.max(0, topInset);
    const maxLeft = viewport.width - VIEWPORT_MARGIN - card.width;
    const maxTop = viewport.height - VIEWPORT_MARGIN - card.height;

    if (!target) {
        return {
            left: clamp((viewport.width - card.width) / 2, VIEWPORT_MARGIN, maxLeft),
            top: clamp((viewport.height + Math.max(0, topInset) - card.height) / 2, minTop, maxTop),
        };
    }

    const right = target.left + target.width;
    const bottom = target.top + target.height;
    const centeredLeft = clamp(target.left + (target.width - card.width) / 2, VIEWPORT_MARGIN, maxLeft);
    const centeredTop = clamp(target.top + (target.height - card.height) / 2, minTop, maxTop);

    const candidates = [
        { left: centeredLeft, top: bottom + CARD_GAP },
        { left: centeredLeft, top: target.top - CARD_GAP - card.height },
        { left: right + CARD_GAP, top: centeredTop },
        { left: target.left - CARD_GAP - card.width, top: centeredTop },
    ];

    const fitting = candidates.find(candidate =>
        candidate.left >= VIEWPORT_MARGIN
        && candidate.top >= minTop
        && candidate.left + card.width <= viewport.width - VIEWPORT_MARGIN
        && candidate.top + card.height <= viewport.height - VIEWPORT_MARGIN,
    );
    const chosen = fitting ?? candidates.reduce((best, candidate) =>
        overflow(candidate, card, viewport) < overflow(best, card, viewport) ? candidate : best,
    );

    return {
        left: clamp(chosen.left, VIEWPORT_MARGIN, maxLeft),
        top: clamp(chosen.top, minTop, maxTop),
    };
}
