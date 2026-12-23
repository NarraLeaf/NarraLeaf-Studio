import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Info, X, XCircle, type LucideIcon } from "lucide-react";
import { Notification, NotificationType } from "@/lib/workspace/services/ui/types";
import { useWorkspace } from "../../context";
import { UIService } from "@/lib/workspace/services/core/UIService";
import { Services } from "@/lib/workspace/services/services";
import { useTranslation } from "@/lib/i18n";
import { Button } from "@/lib/components/elements";
import { ToolbarButton } from "@/lib/components/elements/ToolbarButton";
import { cn } from "@/lib/utils/cn";
import { cardOffsets, visibleCardCount } from "./notificationStack";

/** One outline glyph per type, from the icon set the rest of the workspace uses. */
const TYPE_ICON: Record<NotificationType, LucideIcon> = {
    [NotificationType.Info]: Info,
    [NotificationType.Success]: CheckCircle2,
    [NotificationType.Warning]: AlertTriangle,
    [NotificationType.Error]: XCircle,
};

/** Info reuses `primary`; there is no separate info token (design-system §1). */
const TYPE_ACCENT: Record<NotificationType, string> = {
    [NotificationType.Info]: "border-l-primary text-primary",
    [NotificationType.Success]: "border-l-success text-success",
    [NotificationType.Warning]: "border-l-warning text-warning",
    [NotificationType.Error]: "border-l-danger text-danger",
};

/**
 * Vertical space between cards, in px. The stack positions its cards itself rather than letting a
 * flex column do it, so this is the gap: there is no `gap-2` to mirror.
 */
const CARD_GAP = 8;

/**
 * How tall a card's text may get before the rest is folded away, in px - a heading plus about five
 * lines of detail. A compiler error pasted into `detail` can be a paragraph, and a stack of those
 * would spend the whole window height on one event; folding keeps every card roughly the size of
 * the thing it is reporting, and the author unfolds the one they care about.
 *
 * The actions sit OUTSIDE the fold on purpose: reaching an action must never require unfolding the
 * card first. The fold hides reading matter, never the way out of it.
 */
const TEXT_FOLD_HEIGHT = 112;

/** Gap between the stack and the chrome it must not reach over, in px. */
const STACK_MARGIN = 16;

/**
 * Individual notification item.
 *
 * A notification is an overlay, so it sits on the opaque overlay surface rather than on a
 * translucent wash of its own accent colour behind a blur: a message that may carry a build path
 * or a compiler error is the last thing that can afford to be read against a blurred screenshot of
 * whatever is underneath it. The type is carried by the icon and a hairline down the leading edge
 * instead, neither of which touches the contrast of the words.
 */
function NotificationItem({
    notification,
    onClose,
    presented,
}: {
    notification: Notification;
    onClose: () => void;
    /** False while the card is still waiting its turn: it is mounted for measurement only. */
    presented: boolean;
}) {
    const { t } = useTranslation();
    const Icon = TYPE_ICON[notification.type];
    const accent = TYPE_ACCENT[notification.type];

    const textRef = useRef<HTMLDivElement>(null);
    const [folded, setFolded] = useState(true);
    const [foldable, setFoldable] = useState(false);
    const [hovered, setHovered] = useState(false);

    // Whether anything is under the fold at all, read from the element that carries the clamp and
    // after layout - so it answers for the text as it actually wrapped, not for a character count
    // guessing at it.
    useLayoutEffect(() => {
        const element = textRef.current;
        if (!element || !folded) {
            return;
        }
        const measure = () => setFoldable(element.scrollHeight > element.clientHeight + 1);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [folded, notification.message, notification.detail]);

    // The countdown belongs to the view, not to the service. A card still waiting in the queue has
    // not been read; one the pointer is resting on, or that the author has unfolded, is being read
    // right now. All three are the same rule: a notification only spends its time while it is
    // actually on screen and unattended.
    const dismissRef = useRef(onClose);
    dismissRef.current = onClose;
    const remainingRef = useRef(notification.timeout ?? 0);
    const counting = presented && !hovered && folded;

    useEffect(() => {
        if (!counting || remainingRef.current <= 0) {
            return;
        }
        const startedAt = Date.now();
        const timer = setTimeout(() => dismissRef.current(), remainingRef.current);
        return () => {
            clearTimeout(timer);
            remainingRef.current -= Date.now() - startedAt;
        };
    }, [counting]);

    // Unfolding is available whenever there is something under the fold, and folding back is
    // available whenever the card is open - a card that was unfolded and then had its overflow
    // measured away still has to be closable again.
    const foldToggleShown = foldable || !folded;
    const toggleFold = () => {
        if (foldToggleShown) {
            setFolded(current => !current);
        }
    };

    // Anywhere on the card unfolds it, except when the click ended a drag over the text: the whole
    // point of a build error in a toast is that it can be selected and copied, and a selection that
    // refolded the card as it was released would take the text away at the moment it was wanted.
    const handleCardClick = () => {
        if (window.getSelection()?.toString()) {
            return;
        }
        toggleFold();
    };

    return (
        <div
            role={notification.type === NotificationType.Error ? "alert" : "status"}
            onClick={handleCardClick}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            className={cn(
                "flex w-full items-start gap-3 rounded-lg p-3",
                // The left edge is twice as thick as the other three: it is the stripe
                // that carries the card's type colour (see TYPE_ACCENT). Each side's
                // width is named on its own rather than a blanket `border` that a
                // `border-l-2` then has to override - one declaration per edge, with
                // nothing to undo.
                "border-y border-r border-l-2 border-edge bg-surface-overlay",
                // A light shadow rather than a dramatic one. The card is opaque and bordered
                // already, so the shadow only has to lift it off what is behind it; a heavy one
                // cuts each card out of the window instead of laying it on top.
                "shadow-sm shadow-black/20",
                // The arrival plays when the card is PRESENTED, not when it is mounted: a card that
                // waited in the queue was mounted long ago, off-screen, and would otherwise take its
                // place in silence. Adding the class on promotion is what starts the animation.
                presented && "animate-toast-in",
                accent,
            )}
        >
            <Icon className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />

            <div className="min-w-0 flex-1">
                <div
                    ref={textRef}
                    className="relative overflow-hidden"
                    style={folded ? { maxHeight: TEXT_FOLD_HEIGHT } : undefined}
                >
                    <p className="nl-selectable-text text-sm font-medium text-fg">{notification.message}</p>
                    {/* Line breaks in the detail are kept: a detail listing several files puts one on
                        each line, and run together they read as one sentence. */}
                    {notification.detail && (
                        <p className="nl-selectable-text mt-1 whitespace-pre-line text-xs text-fg-muted">{notification.detail}</p>
                    )}
                    {/* The last line fades out instead of being cut through the middle of itself, so a
                        folded card reads as "there is more" rather than as a rendering fault. */}
                    {folded && foldable && (
                        <div
                            aria-hidden
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-surface-overlay"
                        />
                    )}
                </div>

                {foldToggleShown && (
                    <button
                        type="button"
                        onClick={(event) => {
                            event.stopPropagation();
                            toggleFold();
                        }}
                        aria-expanded={!folded}
                        className={cn(
                            "mt-1 flex items-center gap-1 cursor-default text-2xs text-fg-subtle",
                            "transition-colors hover:text-fg-muted",
                        )}
                    >
                        <ChevronDown className={cn("h-3 w-3 transition-transform", !folded && "rotate-180")} aria-hidden />
                        {folded ? t("common.expand") : t("common.collapse")}
                    </button>
                )}

                {notification.actions && notification.actions.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                        {notification.actions.map((action, index) => (
                            <Button
                                key={index}
                                size="sm"
                                variant={action.primary ? "primary" : "secondary"}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    action.onClick();
                                    if (!action.keepOpen) {
                                        onClose();
                                    }
                                }}
                            >
                                {action.label}
                            </Button>
                        ))}
                    </div>
                )}
            </div>

            {notification.closable && (
                <ToolbarButton
                    size="xs"
                    onClick={(event) => {
                        event.stopPropagation();
                        onClose();
                    }}
                    className="-mr-1 -mt-1 flex-shrink-0"
                    aria-label={t("common.close")}
                >
                    <X className="h-3.5 w-3.5" />
                </ToolbarButton>
            )}
        </div>
    );
}

export interface NotificationContainerProps {
    /**
     * Width of the column the stack keeps clear on the right, in px - the right selector rail.
     * That rail is a permanent column of controls, and a toast parked over it takes them away for
     * as long as it is up.
     */
    rightInset?: number;
    /** Height reserved at the bottom, in px - the status bar, when it is shown. */
    bottomInset?: number;
    /**
     * The window's content area, whose top edge the stack starts under. The lines that stand between
     * the title bar and it say something the author has to act on, with the button to do it at their
     * right end - which is where this stack is.
     */
    areaRef?: RefObject<HTMLElement | null>;
}

/**
 * Notification container
 *
 * Shows the active notifications in the top-right corner, inside the box left over by the title
 * bar and the lines under it, the status bar and the right selector rail. Cards beyond what that box holds wait their
 * turn instead of being drawn over the window chrome - see ./notificationStack.
 *
 * The stack owns its own layout. Each card is absolutely placed at an offset it can transition to,
 * so dismissing one slides the cards below it up rather than snapping them, and a card promoted
 * out of the queue arrives with the same entrance a freshly raised one gets. Both movements are
 * short: cards behind are waiting, and a stack that took its time reporting one thing would be in
 * the way of the next.
 */
export function NotificationContainer({ rightInset = 0, bottomInset = 0, areaRef }: NotificationContainerProps = {}) {
    const { context } = useWorkspace();
    const { tn } = useTranslation();
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [available, setAvailable] = useState(0);
    const [heights, setHeights] = useState<Record<string, number>>({});
    const containerRef = useRef<HTMLDivElement>(null);
    const cardRefs = useRef(new Map<string, HTMLElement>());
    /** Ids that have been rendered in a visible slot once, and may therefore animate to the next. */
    const placedRef = useRef(new Set<string>());
    /** How many cards the last render put on screen, for the layout effect below. */
    const shownRef = useRef(0);
    /** Height of the waiting line, measured rather than assumed - it is a line of translated text. */
    const [noticeHeight, setNoticeHeight] = useState(0);
    const noticeRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!context) return;

        const uiService = context.services.get<UIService>(Services.UI);
        const store = uiService.getStore();

        // Initial state
        setNotifications(store.getNotifications());

        // Subscribe to changes
        const events = uiService.getEvents();
        const unsubscribe = events.on("stateChanged", (changes) => {
            if (changes.notifications) {
                setNotifications([...changes.notifications]);
            }
        });

        return unsubscribe;
    }, [context]);

    // The box the stack has to live in. Watched rather than measured once: the window resizes, and
    // the status bar comes and goes.
    useLayoutEffect(() => {
        const element = containerRef.current;
        if (!element) {
            return;
        }
        const update = () => setAvailable(element.clientHeight);
        update();
        const observer = new ResizeObserver(update);
        observer.observe(element);
        return () => observer.disconnect();
    }, [notifications.length === 0]);

    // The area gives up height for every line that appears above it, so watching its size is how a
    // line coming or going is heard.
    const [areaTop, setAreaTop] = useState(0);
    useLayoutEffect(() => {
        const area = areaRef?.current;
        if (!area || notifications.length === 0) {
            return;
        }
        const update = () => setAreaTop(Math.round(area.getBoundingClientRect().top));
        update();
        const observer = new ResizeObserver(update);
        observer.observe(area);
        return () => observer.disconnect();
    }, [areaRef, notifications.length === 0]);

    // Every card is mounted, queued ones included: a card's height is what decides whether it fits,
    // and there is no way to ask for that without laying it out. The queued ones are parked at the
    // end of the stack and left unpainted, so they measure without showing.
    useLayoutEffect(() => {
        // Only the cards that are actually in a slot count as placed. A queued one is parked below
        // the stack, and letting it transition from there would send it sweeping up across the
        // status bar on the frame it was promoted; unplaced, it takes its slot outright and only
        // its own arrival animation plays.
        const placed = new Set(notifications.slice(0, shownRef.current).map(notification => notification.id));
        for (const id of placedRef.current) {
            if (!placed.has(id)) {
                placedRef.current.delete(id);
            }
        }
        for (const id of placed) {
            placedRef.current.add(id);
        }
        // The waiting line is measured only while it is up, and its last height is kept once it
        // goes: zeroing it would give the space back, admit one more card, and put the line back -
        // which is the same measurement oscillating rather than a stack settling.
        if (noticeRef.current) {
            const measured = noticeRef.current.offsetHeight;
            setNoticeHeight(previous => (previous === measured ? previous : measured));
        }
        setHeights(previous => {
            const next: Record<string, number> = {};
            for (const notification of notifications) {
                const element = cardRefs.current.get(notification.id);
                next[notification.id] = element ? element.offsetHeight : 0;
            }
            const ids = Object.keys(next);
            if (ids.length === Object.keys(previous).length && ids.every(id => previous[id] === next[id])) {
                return previous;
            }
            return next;
        });
    });

    const registerCard = useCallback((id: string) => (element: HTMLElement | null) => {
        if (element) {
            cardRefs.current.set(id, element);
        } else {
            cardRefs.current.delete(id);
        }
    }, []);

    if (notifications.length === 0 || !context) {
        return null;
    }

    const shown = visibleCardCount(
        notifications.map(n => heights[n.id] ?? 0),
        CARD_GAP,
        available,
        noticeHeight,
    );
    shownRef.current = shown;
    const waiting = notifications.length - shown;

    const offsets = cardOffsets(notifications.map(n => heights[n.id] ?? 0), CARD_GAP, shown);

    return (
        <div
            ref={containerRef}
            aria-live="polite"
            style={{
                right: rightInset + STACK_MARGIN,
                bottom: bottomInset + STACK_MARGIN,
                ...(areaTop > 0 ? { top: areaTop + STACK_MARGIN } : {}),
            }}
            data-notifications
            className={cn(
                "fixed top-[calc(var(--nl-window-titlebar-height)+1rem)] z-50",
                "w-96 pointer-events-none",
            )}
        >
            {notifications.map((notification, index) => {
                const queued = index >= shown;
                // A card that has never been placed must not transition into its first position -
                // it would glide down from the top of the stack on the frame it appeared. It gets
                // its offset outright, and the transition from the next render on.
                const settled = placedRef.current.has(notification.id);
                return (
                    <div
                        key={notification.id}
                        ref={registerCard(notification.id)}
                        aria-hidden={queued || undefined}
                        style={{
                            transform: `translateY(${offsets[index]}px)`,
                            // Earlier cards paint over later ones, so a card growing as it is
                            // unfolded covers the ones being pushed down instead of being overlapped
                            // by them halfway through the move.
                            zIndex: notifications.length - index,
                        }}
                        className={cn(
                            "absolute inset-x-0 top-0 pointer-events-auto",
                            settled && "transition-transform duration-150 ease-out",
                            queued && "invisible pointer-events-none",
                        )}
                    >
                        <NotificationItem
                            notification={notification}
                            presented={!queued}
                            onClose={() => {
                                const uiService = context.services.get<UIService>(Services.UI);
                                uiService.notifications.close(notification.id);
                            }}
                        />
                    </div>
                );
            })}

            {/* What is still behind the last card. `offsets[shown]` is where the queue is parked,
                which is exactly one gap past the bottom of the visible stack. Not announced: the
                live region is for the messages themselves, and a count that changes with every
                dismissal would be read out over them. */}
            {waiting > 0 && (
                <div
                    ref={noticeRef}
                    aria-hidden
                    style={{ transform: `translateY(${offsets[shown]}px)` }}
                    className="absolute inset-x-0 top-0 flex justify-end transition-transform duration-150 ease-out"
                >
                    {/* On the same opaque surface as the cards, for the same reason they are: this
                        line sits over whatever the window is showing, and dim text laid straight on
                        an editor is the one thing it cannot be. No border and no shadow, so it reads
                        as the end of the stack rather than as another card. */}
                    <span className="rounded-md bg-surface-overlay px-2 py-0.5 text-2xs text-fg-muted">
                        {tn("workspace.shell.notifications.queued", waiting)}
                    </span>
                </div>
            )}
        </div>
    );
}
