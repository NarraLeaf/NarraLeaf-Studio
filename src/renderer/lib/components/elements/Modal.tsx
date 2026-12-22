import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { HelpTrigger, type HelpTopicId } from "@/lib/help";
import { isTopFloatingLayer, useFloatingLayer, useHostDocument, useWindowOverlayHost } from "@/lib/components/layout";
import { useTranslation } from "@/lib/i18n";
import { CONTROL_HEIGHT_CLASS } from "./controlSize";
import { cn } from "../../utils/cn";

/**
 * Footer action buttons — same classes as DialogContainer (workspace input / info dialogs).
 *
 * On the shared `md` height, so a footer button matches the fields in the dialog
 * body rather than happening to come out the same because of its padding.
 */
export function dialogFooterButtonClass(options: {
    variant: "secondary" | "primary" | "danger";
    disabled?: boolean;
}): string {
    const base = `inline-flex items-center justify-center ${CONTROL_HEIGHT_CLASS.md} `
        + "px-4 py-1 text-sm rounded-md transition-colors cursor-default";
    if (options.disabled) {
        return `${base} bg-fill-strong text-fg-subtle cursor-not-allowed`;
    }
    if (options.variant === "primary") {
        return `${base} bg-primary hover:brightness-110 text-on-primary font-medium`;
    }
    if (options.variant === "danger") {
        return `${base} bg-danger hover:brightness-110 text-white font-medium`;
    }
    return `${base} bg-fill-subtle hover:bg-fill text-fg-muted`;
}

/**
 * Escape closes the dialog, for a dialog that is not a {@link Modal}.
 *
 * A handful of overlays are hand-built rather than wrapped in `Modal` because they position against
 * a trigger instead of centring - the asset picker and the thumbnail cropper - and each of them
 * silently lacked the one keystroke every dialog is expected to answer. This is the behaviour
 * `Modal` has always had, lifted out so there is one definition of it rather than a copy per
 * overlay.
 *
 * It is a floating layer without a box (`useFloatingLayer`), so it keeps the rule every layer keeps:
 * Escape closes the topmost layer and only it, so a picker opened from a dialog closes without taking
 * the dialog with it. Anything nested that means to answer Escape itself still keeps precedence by
 * calling `stopPropagation`. An overlay that can hand over its box should call `useFloatingLayer`
 * itself, and get focus handling as well.
 */
export function useEscapeToClose(active: boolean, onClose: () => void): void {
    useFloatingLayer({ open: active, onClose, scope: "none", dismissWhenHidden: false });
}

export interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    title?: string;
    /**
     * Whose dialog this is, when it is not Studio's own: a plugin's name, for a dialog Studio
     * draws on the plugin's behalf.
     *
     * Shown beside the title as an element of its own, in a form no title can take. The title is
     * the other party's words - it can say anything, the name of somebody else included - so who
     * the dialog belongs to is not left for the title to say.
     */
    owner?: string;
    children: React.ReactNode;
    size?: "sm" | "md" | "lg" | "xl";
    closeOnOverlayClick?: boolean;
    closeOnEscape?: boolean;
    showCloseButton?: boolean;
    footer?: React.ReactNode;
    className?: string;
    /**
     * Tags the dialog for `F1` and puts a `?` beside its close button.
     *
     * Opt-in per dialog and left off by default: most dialogs ask one question that their own
     * words answer, and a `?` on every one of them is a glyph the author learns to ignore. Set it
     * where the dialog decides something the author cannot see from the controls in it.
     */
    helpTopic?: HelpTopicId;
}

const sizeStyles = {
    /** Align with DialogContainer default width (500px). */
    sm: "max-w-[500px]",
    md: "max-w-lg",
    lg: "max-w-2xl",
    xl: "max-w-4xl",
};

const bodyScrollLocks = new WeakMap<Document, { count: number; overflow: string }>();

function lockBodyScroll(doc: Document): () => void {
    let lock = bodyScrollLocks.get(doc);
    if (!lock) {
        lock = { count: 0, overflow: doc.body.style.overflow };
        bodyScrollLocks.set(doc, lock);
        doc.body.style.overflow = "hidden";
    }
    lock.count += 1;
    return () => {
        lock.count -= 1;
        if (lock.count === 0) {
            doc.body.style.overflow = lock.overflow;
            bodyScrollLocks.delete(doc);
        }
    };
}

/**
 * Modal shell aligned with workspace DialogContainer (layout, colors, motion).
 */
export function Modal({
    isOpen,
    onClose,
    title,
    owner,
    children,
    size = "md",
    closeOnOverlayClick = true,
    closeOnEscape = true,
    showCloseButton = true,
    footer,
    className = "",
    helpTopic,
}: ModalProps) {
    const { t } = useTranslation();
    const overlayHost = useWindowOverlayHost();
    const doc = useHostDocument();
    const panelRef = useRef<HTMLDivElement | null>(null);
    // Whether the press behind a backdrop click began with this dialog on top; see `DialogContainer`.
    const overlayPressClosesRef = useRef(false);
    // A dialog: focus moves in when it opens, Tab cannot walk out to the page behind it, and focus
    // goes back to whatever opened it when it closes.
    useFloatingLayer({
        open: isOpen,
        onClose,
        panelRef,
        scope: "trap",
        closeOnEscape,
        dismissWhenHidden: false,
    });
    useEffect(() => {
        if (!isOpen) return;
        return lockBodyScroll(doc);
    }, [doc, isOpen]);

    if (!isOpen) return null;

    const handleOverlayClick = (e: React.MouseEvent) => {
        const pressClosed = overlayPressClosesRef.current;
        overlayPressClosesRef.current = false;
        if (closeOnOverlayClick && e.target === e.currentTarget && pressClosed) {
            onClose();
        }
    };

    /*
     * Raised into the window's overlay layer rather than left where the caller sits: `z-50` is only
     * a rank within the nearest stacking context, and callers live inside panels. The project
     * panel's slide-in sub-page is `absolute inset-0 z-10`, so the Live2D / Spine installer raised
     * from it had a ceiling of 10 and the dock seams (15) and editor split sash (10) painted across
     * it. See `useWindowOverlayHost` for why the layer goes there and not to `document.body`.
     */
    return createPortal(
        <div className="nl-window-content-layer z-50 flex items-center justify-center p-4">
            {/* Backdrop. Full *window* (`fixed inset-0`), not just this layer: the layer starts
                below the titlebar, and the launcher's titlebar covers only the right column, so an
                `absolute inset-0` backdrop leaves the top 40px of its sidebar - logo included -
                undimmed. That strip is bare content on Windows, where the sidebar gets no macOS
                drag spacer, so the seam lands mid-logo. Everywhere else the window's own titlebar
                fills the strip and paints above this at `z-[20000]`; the `nl-modal-backdrop`
                class makes it lay the same dim over itself (styles.css), controls still clickable.
                The panel keeps centering inside the layer, below the titlebar, so the titlebar
                never crosses it. */}
            <div
                className="nl-modal-backdrop bg-black/60 backdrop-blur-sm animate-fade-in fixed inset-0"
                onPointerDown={() => {
                    overlayPressClosesRef.current = isTopFloatingLayer(panelRef.current);
                }}
                onClick={handleOverlayClick}
            />

            {/* Modal panel */}
            <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                className={cn(
                    "relative bg-surface-raised border border-edge rounded-lg shadow-2xl animate-scale-in",
                    sizeStyles[size], "w-full max-h-[90vh] overflow-hidden",
                    className,
                )}
                data-help-topic={helpTopic}
            >
                {/* Header */}
                {(title || owner || showCloseButton) && (
                    <div className="group/help flex items-center justify-between gap-1 px-6 py-4 border-b border-edge">
                        {/* `flex-1` so the two trailing controls sit together on the right rather
                            than being spread apart by the close button's own `ml-auto`. */}
                        {(title || owner) && (
                            <h2 className="min-w-0 flex-1 text-base font-semibold text-fg">
                                {title ? <bdi>{title}</bdi> : null}
                                {owner ? (
                                    <bdi
                                        data-dialog-owner=""
                                        className={cn(
                                            "inline-block max-w-full truncate rounded border border-edge px-1.5 py-0.5 align-middle text-2xs font-normal text-fg-muted",
                                            title && "ml-2",
                                        )}
                                    >
                                        {owner}
                                    </bdi>
                                ) : null}
                            </h2>
                        )}
                        {helpTopic && <HelpTrigger topic={helpTopic} />}
                        {showCloseButton && (
                            <button
                                type="button"
                                onClick={onClose}
                                className="p-1 rounded-md hover:bg-fill transition-colors ml-auto"
                                aria-label={t("dialogs.modal.close")}
                            >
                                <X className="w-5 h-5 text-fg-muted" strokeWidth={2} />
                            </button>
                        )}
                    </div>
                )}

                {/* Content */}
                <div className="px-6 py-4 overflow-y-auto max-h-[calc(90vh-140px)] text-fg">
                    {children}
                </div>

                {/* Footer */}
                {footer && (
                    <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-edge bg-surface-overlay">
                        {footer}
                    </div>
                )}
            </div>
        </div>,
        overlayHost,
    );
}

/**
 * Confirm dialog modal with preset actions
 */
export function ConfirmModal({
    isOpen,
    onClose,
    onConfirm,
    title,
    message,
    confirmText,
    cancelText,
    variant = "danger",
    isLoading = false,
    owner,
}: {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
    title?: string;
    /** See `ModalProps.owner`. */
    owner?: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    variant?: "primary" | "danger";
    isLoading?: boolean;
}) {
    const { t } = useTranslation();
    const resolvedTitle = title ?? t("dialogs.modal.confirmTitle");
    const resolvedConfirmText = confirmText ?? t("common.confirm");
    const resolvedCancelText = cancelText ?? t("common.cancel");
    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={resolvedTitle}
            owner={owner}
            size="sm"
            footer={
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        className={dialogFooterButtonClass({ variant: "secondary", disabled: isLoading })}
                        onClick={onClose}
                        disabled={isLoading}
                    >
                        {resolvedCancelText}
                    </button>
                    <button
                        type="button"
                        className={dialogFooterButtonClass({
                            variant: variant === "danger" ? "danger" : "primary",
                            disabled: isLoading,
                        })}
                        onClick={onConfirm}
                        disabled={isLoading}
                        // A confirmation that removes nothing starts on its button, so Return answers
                        // it as a Mac dialog's default button does. A destructive one keeps the panel's
                        // own focus, so Return pressed out of habit deletes nothing.
                        data-autofocus={variant === "primary" ? "" : undefined}
                    >
                        {resolvedConfirmText}
                    </button>
                </div>
            }
        >
            <p className="text-sm text-fg whitespace-pre-wrap">{message}</p>
        </Modal>
    );
}

/**
 * Alert modal for simple notifications
 */
export function AlertModal({
    isOpen,
    onClose,
    title,
    message,
    confirmText,
    owner,
}: {
    isOpen: boolean;
    onClose: () => void;
    title?: string;
    /** See `ModalProps.owner`. */
    owner?: string;
    message: string;
    confirmText?: string;
}) {
    const { t } = useTranslation();
    const resolvedTitle = title ?? t("dialogs.modal.alertTitle");
    const resolvedConfirmText = confirmText ?? t("common.ok");
    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={resolvedTitle}
            owner={owner}
            size="sm"
            footer={
                <button
                    type="button"
                    className={dialogFooterButtonClass({ variant: "primary" })}
                    onClick={onClose}
                >
                    {resolvedConfirmText}
                </button>
            }
        >
            <p className="text-sm text-fg whitespace-pre-wrap">{message}</p>
        </Modal>
    );
}

export { ModalBody, ModalFooter, ModalHeader } from "./ModalParts";
