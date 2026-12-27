import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
import { Button } from "@/lib/components/elements";
import { useFloatingLayer, useHostDocument, useHostWindow, useWindowOverlayHost } from "@/lib/components/layout";
import { useTranslation } from "@/lib/i18n";
import { placeTutorialCard, type OverlayRect, type OverlaySize } from "./placement";

/**
 * A lightweight coach-mark layer: everything except the target is dimmed, while the target stays
 * bright and interactive. It is intentionally not a focus trap: the explanation card is a dialog,
 * Escape exits, and window controls stay usable while content around the target is blocked.
 */
export interface TutorialOverlayProps {
    open: boolean;
    currentStep: number;
    totalSteps: number;
    title: string;
    description: string;
    /** Chapter name shown beside the progress indicator and exposed on the card. */
    chapterLabel?: string;
    /** CSS selector of the element to spotlight. A missing target falls back to a centred card. */
    targetSelector?: string | null;
    /**
     * CSS selector of the element the card should sit beside. Defaults to the spotlight target;
     * set this when the spotlight sits inside a popup so the card stays outside the popup.
     */
    placementSelector?: string | null;
    onBack?: () => void;
    onNext?: () => void;
    onExit: () => void;
    nextLabel?: string;
    nextDisabled?: boolean;
    /** Keep the exit control without rendering the primary Next/Finish action. */
    showNext?: boolean;
    busy?: boolean;
    /**
     * Interactive steps keep the scrim visible for contrast, but let pointer input pass through it
     * so the author can operate menus, selectors, dialogs and canvases behind the overlay.
     */
    interactive?: boolean;
    /**
     * Block pointer input on dimmed content outside the target. The highlighted target and window
     * controls stay interactive; titlebar surroundings remain usable for dragging and window controls.
     */
    blockOutsideTarget?: boolean;
}

const SCRIM_STYLE: CSSProperties = { backgroundColor: "rgb(0 0 0 / 0.62)" };
const TARGET_PADDING = 6;
const MEASURE_INTERVAL_MS = 120;
const CARD_WIDTH = 320;
const CARD_HEIGHT = 184;

type TargetState = {
    rect: OverlayRect | null;
    placementRect: OverlayRect | null;
    inTitlebar: boolean;
};

function sameNumber(a: number, b: number): boolean {
    return Math.abs(a - b) < 0.5;
}

function sameRect(a: OverlayRect | null, b: OverlayRect | null): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return sameNumber(a.left, b.left)
        && sameNumber(a.top, b.top)
        && sameNumber(a.width, b.width)
        && sameNumber(a.height, b.height);
}

function clampRectToViewport(rect: DOMRect, viewport: OverlaySize): OverlayRect {
    const left = Math.max(0, rect.left - TARGET_PADDING);
    const top = Math.max(0, rect.top - TARGET_PADDING);
    const right = Math.min(viewport.width, rect.right + TARGET_PADDING);
    const bottom = Math.min(viewport.height, rect.bottom + TARGET_PADDING);
    return {
        left,
        top,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top),
    };
}

export function TutorialOverlay({
    open,
    currentStep,
    totalSteps,
    title,
    description,
    chapterLabel,
    targetSelector = null,
    placementSelector = null,
    onBack,
    onNext,
    onExit,
    nextLabel,
    nextDisabled = false,
    showNext = true,
    busy = false,
    interactive = false,
    blockOutsideTarget = true,
}: TutorialOverlayProps) {
    const { t } = useTranslation();
    const overlayHost = useWindowOverlayHost();
    const hostWindow = useHostWindow();
    const hostDocument = useHostDocument();
    const cardRef = useRef<HTMLDivElement | null>(null);
    const [target, setTarget] = useState<TargetState>({ rect: null, placementRect: null, inTitlebar: false });
    const [titlebarBottom, setTitlebarBottom] = useState(0);
    const [viewport, setViewport] = useState<OverlaySize>(() => ({
        width: hostWindow?.innerWidth ?? 0,
        height: hostWindow?.innerHeight ?? 0,
    }));
    const [cardSize, setCardSize] = useState<OverlaySize>({ width: CARD_WIDTH, height: CARD_HEIGHT });

    useFloatingLayer({
        open,
        onClose: onExit,
        panelRef: cardRef,
        initialFocus: false,
        scope: "none",
        closeOnEscape: true,
        dismissWhenHidden: false,
    });

    useLayoutEffect(() => {
        if (!open || !hostWindow || !hostDocument) return;
        const win = hostWindow;
        const doc = hostDocument;
        let frame = 0;
        let observedElements: HTMLElement[] = [];
        let observer: ResizeObserver | null = null;

        const findVisible = (selector: string | null): HTMLElement | null => {
            if (!selector) return null;
            for (const candidate of doc.querySelectorAll<HTMLElement>(selector)) {
                const candidateBounds = candidate.getBoundingClientRect();
                if (candidateBounds.width > 0 && candidateBounds.height > 0) {
                    return candidate;
                }
            }
            return null;
        };

        const schedule = () => {
            if (frame) return;
            if (typeof win.requestAnimationFrame === "function") {
                frame = win.requestAnimationFrame(measure);
            } else {
                measure();
            }
        };

        function measure() {
            frame = 0;
            const nextViewport = { width: win.innerWidth, height: win.innerHeight };
            setViewport(prev => (
                prev.width === nextViewport.width && prev.height === nextViewport.height ? prev : nextViewport
            ));

            const titlebar = doc.querySelector<HTMLElement>(".nl-titlebar");
            const nextTitlebarBottom = titlebar?.getBoundingClientRect().bottom ?? 0;
            setTitlebarBottom(prev => (sameNumber(prev, nextTitlebarBottom) ? prev : Math.max(0, nextTitlebarBottom)));

            const element = findVisible(targetSelector);
            const placementElement = placementSelector && placementSelector !== targetSelector
                ? findVisible(placementSelector)
                : element;
            const nextObserved: HTMLElement[] = [];
            if (element) nextObserved.push(element);
            if (placementElement && placementElement !== element) nextObserved.push(placementElement);
            if (
                nextObserved.length !== observedElements.length
                || nextObserved.some((item, index) => observedElements[index] !== item)
            ) {
                observer?.disconnect();
                observedElements = nextObserved;
                if (nextObserved.length > 0 && typeof ResizeObserver === "function") {
                    observer = new ResizeObserver(schedule);
                    for (const item of nextObserved) observer.observe(item);
                }
            }

            if (!element) {
                setTarget(prev => (
                    prev.rect === null && prev.placementRect === null && !prev.inTitlebar
                        ? prev
                        : { rect: null, placementRect: null, inTitlebar: false }
                ));
                return;
            }

            const bounds = element.getBoundingClientRect();
            const rect = clampRectToViewport(bounds, nextViewport);
            if (rect.width <= 0 || rect.height <= 0) {
                setTarget(prev => (
                    prev.rect === null && prev.placementRect === null && !prev.inTitlebar
                        ? prev
                        : { rect: null, placementRect: null, inTitlebar: false }
                ));
                return;
            }
            const placementBounds = placementElement?.getBoundingClientRect();
            const placementRect = placementBounds
                ? clampRectToViewport(placementBounds, nextViewport)
                : null;
            const inTitlebar = element.closest(".nl-titlebar") !== null;
            setTarget(prev => (
                prev.inTitlebar === inTitlebar
                && sameRect(prev.rect, rect)
                && sameRect(prev.placementRect, placementRect)
                    ? prev
                    : { rect, placementRect, inTitlebar }
            ));
        }

        measure();
        const timer = win.setInterval(schedule, MEASURE_INTERVAL_MS);
        win.addEventListener("resize", schedule);
        win.addEventListener("scroll", schedule, true);
        if (typeof ResizeObserver === "function") {
            const rootObserver = new ResizeObserver(schedule);
            rootObserver.observe(doc.documentElement);
            return () => {
                win.clearInterval(timer);
                win.removeEventListener("resize", schedule);
                win.removeEventListener("scroll", schedule, true);
                if (typeof win.cancelAnimationFrame === "function") win.cancelAnimationFrame(frame);
                observer?.disconnect();
                rootObserver.disconnect();
            };
        }

        return () => {
            win.clearInterval(timer);
            win.removeEventListener("resize", schedule);
            win.removeEventListener("scroll", schedule, true);
            if (typeof win.cancelAnimationFrame === "function") win.cancelAnimationFrame(frame);
            observer?.disconnect();
        };
    }, [open, targetSelector, placementSelector, hostWindow, hostDocument]);

    useLayoutEffect(() => {
        if (!open) return;
        const card = cardRef.current;
        if (!card) return;
        let lastWidth = 0;
        let lastHeight = 0;
        const measureCard = () => {
            const bounds = card.getBoundingClientRect();
            if (bounds.width <= 0 || bounds.height <= 0) return;
            if (sameNumber(bounds.width, lastWidth) && sameNumber(bounds.height, lastHeight)) return;
            lastWidth = bounds.width;
            lastHeight = bounds.height;
            setCardSize({ width: bounds.width, height: bounds.height });
        };
        measureCard();
        const timer = hostWindow?.setInterval(measureCard, 200);
        const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measureCard) : null;
        observer?.observe(card);
        return () => {
            if (timer !== undefined) hostWindow?.clearInterval(timer);
            observer?.disconnect();
        };
    }, [open, currentStep, title, description, nextLabel, hostWindow]);

    const position = useMemo(
        () => placeTutorialCard(target.placementRect ?? target.rect, cardSize, viewport, titlebarBottom),
        [target.placementRect, target.rect, cardSize, viewport, titlebarBottom],
    );

    if (!open || !overlayHost || !hostDocument) return null;

    const rect = target.rect;
    const titlebarTarget = rect !== null && target.inTitlebar;
    const safeTop = Math.min(Math.max(0, titlebarBottom), viewport.height);
    const contentPointer: CSSProperties["pointerEvents"] =
        !interactive && blockOutsideTarget ? "auto" : "none";
    const band = (
        key: string,
        left: number,
        top: number,
        width: number,
        height: number,
        pointerEvents: CSSProperties["pointerEvents"],
        className?: string,
    ): { key: string; style: CSSProperties; className?: string } => ({
        key,
        className,
        style: {
            position: "fixed",
            left,
            top,
            width: Math.max(0, width),
            height: Math.max(0, height),
            pointerEvents,
        },
    });
    const bands: Array<{ key: string; style: CSSProperties; className?: string }> = [];

    if (titlebarTarget && rect) {
        // The spotlight sits above the titlebar so it can frame Run or the search box, while the
        // titlebar itself stays clickable for dragging and window controls. Content below it follows
        // contentPointer, so only non-interactive steps block it.
        bands.push(
            band("titlebar-top", 0, 0, viewport.width, rect.top, "none"),
            band("titlebar-left", 0, rect.top, rect.left, rect.height, "none"),
            band("titlebar-right", rect.left + rect.width, rect.top, viewport.width - rect.left - rect.width, rect.height, "none"),
            band("titlebar-bottom", 0, rect.top + rect.height, viewport.width, safeTop - rect.top - rect.height, "none"),
            band("content", 0, safeTop, viewport.width, viewport.height - safeTop, contentPointer),
        );
    } else {
        // Content steps stay below the titlebar layer. The marker lets the shell dim the native
        // titlebar through its own ::after rule while its controls remain clickable.
        bands.push(band("titlebar", 0, 0, viewport.width, safeTop, "none", "nl-modal-backdrop"));
        if (rect) {
            bands.push(
                band("content-top", 0, safeTop, viewport.width, rect.top - safeTop, contentPointer),
                band("left", 0, rect.top, rect.left, rect.height, contentPointer),
                band("right", rect.left + rect.width, rect.top, viewport.width - rect.left - rect.width, rect.height, contentPointer),
                band("bottom", 0, rect.top + rect.height, viewport.width, viewport.height - rect.top - rect.height, contentPointer),
            );
        } else {
            bands.push(band("content", 0, safeTop, viewport.width, viewport.height - safeTop, contentPointer));
        }
    }

    const primaryLabel = nextLabel ?? (currentStep >= totalSteps - 1
        ? t("tutorial.overlay.finish")
        : t("tutorial.overlay.next"));

    // Scrims and the spotlight stay in the window overlay host so the titlebar keeps its usual
    // stacking order. The explanation card goes to the document body instead: body-portalled
    // pickers such as AssetSelector sit outside the window root's isolate context, so a card
    // inside that context would be painted underneath them. `z-[20005]` clears those pickers
    // while remaining below the tooltip host at `z-[20010]`.
    const scrimLayer = createPortal(
        <div
            className={`pointer-events-none fixed inset-0 ${titlebarTarget ? "z-[20001]" : "z-[19900]"}`}
            data-tutorial-overlay=""
        >
            {bands.map(band => (
                <div
                    key={band.key}
                    aria-hidden="true"
                    data-tutorial-scrim={band.key}
                    className={`animate-fade-in transition-[left,top,width,height] duration-200 ease-out${band.className ? ` ${band.className}` : ""}`}
                    style={{ ...band.style, ...SCRIM_STYLE }}
                />
            ))}

            {rect && (
                <div
                    aria-hidden="true"
                    data-tutorial-spotlight=""
                    className="pointer-events-none fixed rounded-xl border-2 border-primary shadow-2xl ring-4 ring-primary/25 animate-fade-in transition-[left,top,width,height] duration-200 ease-out"
                    style={{
                        left: rect.left,
                        top: rect.top,
                        width: rect.width,
                        height: rect.height,
                    }}
                />
            )}
        </div>,
        overlayHost,
    );

    const card = (
        <div
            ref={cardRef}
            role="dialog"
            aria-labelledby="tutorial-overlay-title"
            aria-describedby="tutorial-overlay-description"
            data-tutorial-card=""
            data-tutorial-chapter={chapterLabel || undefined}
            className="pointer-events-auto fixed z-[20005] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-xl border border-edge-strong bg-surface-raised p-4 text-fg shadow-2xl animate-scale-in transition-[left,top] duration-200 ease-out"
            style={{
                left: position.left,
                top: position.top,
                maxHeight: "calc(100vh - var(--nl-window-titlebar-height, 40px) - 24px)",
            }}
        >
            <div className="flex items-center justify-between gap-2">
                <div
                    key={`header:${chapterLabel ?? ""}:${currentStep}`}
                    className="flex min-w-0 flex-1 flex-col gap-0.5 animate-fade-in"
                    data-tutorial-header=""
                >
                    {chapterLabel ? (
                        <span className="text-2xs font-medium leading-4 text-fg">{chapterLabel}</span>
                    ) : null}
                    <span className="text-2xs leading-4 text-fg-muted" data-tutorial-progress="">
                        {t("tutorial.overlay.progress", {
                            current: Math.min(currentStep + 1, totalSteps),
                            total: totalSteps,
                        })}
                    </span>
                </div>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={onExit}
                    disabled={busy}
                    aria-label={t("tutorial.overlay.exit")}
                >
                    <X className="h-3.5 w-3.5" />
                    {t("tutorial.overlay.exit")}
                </Button>
            </div>

            <div
                key={`copy:${chapterLabel ?? ""}:${currentStep}:${title}:${description}`}
                className="animate-fade-in"
                data-tutorial-content=""
            >
                <h2 id="tutorial-overlay-title" className="mt-2 text-sm font-semibold text-fg">
                    {title}
                </h2>
                <p id="tutorial-overlay-description" className="mt-1.5 text-xs leading-5 text-fg-muted">
                    {description}
                </p>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
                <div>
                    {onBack && currentStep > 0 && (
                        <Button variant="secondary" size="sm" onClick={onBack} disabled={busy}>
                            {t("tutorial.overlay.back")}
                        </Button>
                    )}
                </div>
                {onNext && showNext && (
                    <Button
                        variant="primary"
                        size="sm"
                        onClick={onNext}
                        disabled={nextDisabled || busy}
                    >
                        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {primaryLabel}
                    </Button>
                )}
            </div>
        </div>
    );

    return (
        <>
            {scrimLayer}
            {createPortal(card, hostDocument.body)}
        </>
    );
}
