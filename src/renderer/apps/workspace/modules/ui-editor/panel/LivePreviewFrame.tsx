import { memo, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

type LivePreviewFrameProps = {
    /** Identity of the thing being previewed; a change here throws the cached tree away. */
    previewId: string;
    /** Counter that moves only when this preview's own content changed. */
    contentRevision: number;
    /** Built lazily: not called until the card has been near screen, and rebuilt after an eviction. */
    render: () => ReactNode;
    designWidth: number;
    designHeight: number;
    /**
     * How tall the frame is drawn, in CSS pixels. The frame takes this height itself, so the height
     * the thumbnail is scaled to fit and the height it is given are one number and cannot drift.
     */
    frameHeight: number;
    className: string;
};

/** Margin around the scrollport where a card starts building ahead of reaching the edge. */
const PREVIEW_ROOT_MARGIN = "200px";

/**
 * How long a preview that left the viewport stays built before its tree is released.
 *
 * Short scroll-aways keep the cached tree so scrolling back does not flash; staying away longer
 * than this unmounts `PreviewContent` so a long list holds only what is close to the viewport.
 */
export const PREVIEW_UNMOUNT_GRACE_MS = 20_000;

/**
 * A thumbnail that renders a real element tree, and keeps it only while it is near the viewport.
 *
 * Two things make a panel full of these affordable. The tree is only built after the card has been
 * scrolled near the viewport, so opening a project with thirty pages costs what is near the screen
 * rather than what exists; and it is rebuilt only when `contentRevision` moves, so editing one page
 * leaves the other twenty-nine cards untouched instead of re-running every widget renderer in the
 * project on each keystroke. A card that leaves the viewport stays built through a short grace
 * period - scrolling back within it must not flash - and is unmounted after that to free its tree.
 */
export const LivePreviewFrame = memo(
    function LivePreviewFrame({
        previewId,
        contentRevision,
        render,
        designWidth,
        designHeight,
        frameHeight,
        className,
    }: LivePreviewFrameProps) {
        const frameRef = useRef<HTMLDivElement | null>(null);
        const [frameWidth, setFrameWidth] = useState(0);
        const [previewMounted, setPreviewMounted] = useState(false);

        useEffect(() => {
            const node = frameRef.current;
            if (!node) {
                return undefined;
            }

            // A width of zero is the panel being hidden, not the card shrinking to nothing: the
            // sidebar keeps a panel mounted under `display: none` while another one is shown. Taking
            // it would drop the built preview and leave the bare frame - near black - on screen
            // when the panel comes back, until the observer fires again and every page re-renders.
            const takeWidth = (width: number) => {
                if (width > 0) {
                    setFrameWidth(width);
                }
            };
            takeWidth(node.clientWidth);

            if (typeof IntersectionObserver !== "function") {
                setPreviewMounted(true);
                const resizeObserver = new ResizeObserver(entries => {
                    const entry = entries[0];
                    takeWidth(entry?.contentRect.width ?? node.clientWidth);
                });
                resizeObserver.observe(node);
                return () => resizeObserver.disconnect();
            }

            let unmountTimer: ReturnType<typeof setTimeout> | null = null;
            let lastIntersecting: boolean | null = null;

            const clearUnmountTimer = () => {
                if (unmountTimer !== null) {
                    clearTimeout(unmountTimer);
                    unmountTimer = null;
                }
            };
            const scheduleUnmount = () => {
                if (unmountTimer !== null) {
                    return;
                }
                unmountTimer = setTimeout(() => {
                    unmountTimer = null;
                    // A hidden panel can have zero width even if no resize record reached us.
                    if (node.clientWidth > 0) {
                        setPreviewMounted(false);
                    }
                }, PREVIEW_UNMOUNT_GRACE_MS);
            };

            const resizeObserver = new ResizeObserver(entries => {
                const entry = entries[0];
                const width = entry?.contentRect.width ?? node.clientWidth;
                takeWidth(width);
                if (width === 0) {
                    // Keep a zero-width hidden panel's cached preview alive.
                    clearUnmountTimer();
                } else if (lastIntersecting === false) {
                    scheduleUnmount();
                }
            });
            resizeObserver.observe(node);

            // A generous margin so a card is already drawn by the time it reaches the edge of the
            // list, rather than appearing under the scroll.
            const intersectionObserver = new IntersectionObserver(
                entries => {
                    lastIntersecting = entries[entries.length - 1]?.isIntersecting ?? false;
                    if (lastIntersecting) {
                        clearUnmountTimer();
                        setPreviewMounted(true);
                        return;
                    }
                    // A hidden sidebar panel is `display: none`, so the observer reports it as away
                    // even though the author did not scroll it out. Leave its cached preview alone;
                    // a zero-width box is not an off-screen card.
                    if (node.clientWidth === 0) {
                        return;
                    }
                    scheduleUnmount();
                },
                { rootMargin: PREVIEW_ROOT_MARGIN },
            );
            intersectionObserver.observe(node);

            return () => {
                clearUnmountTimer();
                resizeObserver.disconnect();
                intersectionObserver.disconnect();
            };
        }, []);

        const safeWidth = Math.max(1, designWidth);
        const safeHeight = Math.max(1, designHeight);
        const scale = frameWidth > 0 ? Math.min(frameWidth / safeWidth, frameHeight / safeHeight) : 0;
        const contentStyle: CSSProperties = {
            left: Math.max(0, (frameWidth - safeWidth * scale) / 2),
            top: Math.max(0, (frameHeight - safeHeight * scale) / 2),
            width: safeWidth,
            height: safeHeight,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
        };

        return (
            <div ref={frameRef} className={className} style={{ height: frameHeight }} aria-hidden="true">
                <div className="relative h-full w-full">
                    {scale > 0 && previewMounted ? (
                        <div className="pointer-events-none absolute" style={contentStyle}>
                            <PreviewContent previewId={previewId} contentRevision={contentRevision} render={render} />
                        </div>
                    ) : null}
                </div>
            </div>
        );
    },
    (previous, next) =>
        previous.previewId === next.previewId &&
        previous.contentRevision === next.contentRevision &&
        previous.designWidth === next.designWidth &&
        previous.designHeight === next.designHeight &&
        previous.frameHeight === next.frameHeight &&
        previous.className === next.className,
);

/**
 * Holds the built tree.
 *
 * Separate from the frame because the frame re-renders on resize, and re-running `render()` there
 * would put every widget renderer in the project back on the critical path of dragging the panel
 * divider. `render` is deliberately excluded from the comparison: it closes over the document, and
 * the document is what `contentRevision` already tracks.
 */
const PreviewContent = memo(
    function PreviewContent({ render }: { previewId: string; contentRevision: number; render: () => ReactNode }) {
        return <>{render()}</>;
    },
    (previous, next) =>
        previous.previewId === next.previewId && previous.contentRevision === next.contentRevision,
);
