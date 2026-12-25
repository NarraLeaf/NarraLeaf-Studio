/**
 * Tooltip text: a revealed word becomes a small glossary entry.
 *
 * The engine makes a revealed custom word take its own clicks when the renderer is registered as
 * interactive. The popup itself is portalled to the document body so it is not clipped by the
 * dialogue box, and clicks inside it never reach the dialogue surface.
 *
 * Comments in English per project convention.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactElement } from "react";
import { createPortal } from "react-dom";
import type { RuntimeInlineTextEffectRenderProps } from "narraleaf-studio/runtime";
import { textParam, useInjectedStyle } from "./effectUtils";

export const TIP_EFFECT_ID = "narraleaf.text-effects.tip";

export const TIP_PARAMS = {
    title: { kind: "text" as const, default: "", multiline: false, maxLength: 120 },
    body: { kind: "text" as const, default: "", multiline: true, maxLength: 600 },
} as const;

const STYLE_ELEMENT_ID = "narraleaf-text-effects-tip";

const STYLE_SHEET = `
.nlfx-tip {
    text-decoration: underline dotted;
    text-underline-offset: 0.18em;
    border-radius: 0.15em;
    cursor: help;
}
.nlfx-tip:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 2px;
}
.nlfx-tip-popover {
    position: fixed;
    z-index: 10000;
    box-sizing: border-box;
    padding: 10px 12px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 8px;
    background: #1b1d22;
    color: #f5f7fa;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    font: 14px/1.5 system-ui, sans-serif;
    text-align: left;
    white-space: normal;
}
.nlfx-tip-title {
    font-weight: 600;
}
.nlfx-tip-body {
    margin-top: 4px;
    opacity: 0.88;
}
`;

type AnchorRect = { top: number; left: number; bottom: number };

export function TipText(props: RuntimeInlineTextEffectRenderProps): ReactElement {
    const rootRef = useRef<HTMLSpanElement | null>(null);
    const popupRef = useRef<HTMLDivElement | null>(null);
    useInjectedStyle(rootRef, STYLE_ELEMENT_ID, STYLE_SHEET);
    const [open, setOpen] = useState(false);
    const [anchor, setAnchor] = useState<AnchorRect | null>(null);
    const [host, setHost] = useState<HTMLElement | null>(null);

    const title = textParam(props.params.title).trim();
    const body = textParam(props.params.body).trim();
    const shownTitle = title || props.fullText;
    const hasContent = Boolean(title || body);

    const openPopup = () => {
        const el = rootRef.current;
        if (!el) {
            return;
        }
        const rect = el.getBoundingClientRect();
        setHost(el.ownerDocument.body);
        setAnchor({ top: rect.top, left: rect.left, bottom: rect.bottom });
        setOpen(true);
    };

    const closePopup = () => setOpen(false);

    useEffect(() => {
        if (!open || !host) {
            return;
        }
        const doc = host.ownerDocument;
        const win = doc.defaultView ?? window;
        const onDown = (event: MouseEvent) => {
            const target = event.target as Node | null;
            if (target && (popupRef.current?.contains(target) || rootRef.current?.contains(target))) {
                return;
            }
            setOpen(false);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Escape") {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            rootRef.current?.focus();
        };
        const onViewportChange = () => setOpen(false);
        doc.addEventListener("mousedown", onDown, true);
        doc.addEventListener("keydown", onKey, true);
        win.addEventListener("resize", onViewportChange);
        win.addEventListener("scroll", onViewportChange, true);
        return () => {
            doc.removeEventListener("mousedown", onDown, true);
            doc.removeEventListener("keydown", onKey, true);
            win.removeEventListener("resize", onViewportChange);
            win.removeEventListener("scroll", onViewportChange, true);
        };
    }, [open, host]);

    useLayoutEffect(() => {
        if (!open) {
            return;
        }
        popupRef.current?.focus?.({ preventScroll: true });
    }, [open, anchor]);

    const onClick = (event: ReactMouseEvent<HTMLSpanElement>) => {
        if (!props.revealed || !hasContent) {
            return;
        }
        event.stopPropagation();
        if (open) {
            closePopup();
        } else {
            openPopup();
        }
    };

    const onKeyDown = (event: ReactKeyboardEvent<HTMLSpanElement>) => {
        if (!props.revealed || !hasContent) {
            return;
        }
        if (event.key !== "Enter" && event.key !== " ") {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (open) {
            closePopup();
        } else {
            openPopup();
        }
    };

    const view = host?.ownerDocument.defaultView ?? window;
    const width = Math.min(280, Math.max(180, view.innerWidth - 16));
    const left = anchor ? Math.min(Math.max(8, anchor.left), Math.max(8, view.innerWidth - width - 8)) : 8;
    const above = Boolean(anchor && anchor.top >= 140);
    const popupStyle: CSSProperties | null = anchor ? {
        top: above ? anchor.top - 8 : anchor.bottom + 8,
        left,
        width,
        transform: above ? "translateY(-100%)" : undefined,
    } : null;

    return (
        <>
            <span
                ref={rootRef}
                className={hasContent ? "nlfx-tip" : undefined}
                role={props.revealed && hasContent ? "button" : undefined}
                tabIndex={props.revealed && hasContent ? 0 : undefined}
                aria-expanded={props.revealed && hasContent ? open : undefined}
                aria-haspopup={props.revealed && hasContent ? "dialog" : undefined}
                onClick={onClick}
                onKeyDown={onKeyDown}
            >
                {props.children}
            </span>
            {open && host && popupStyle
                ? createPortal(
                    <div
                        ref={popupRef}
                        className="nlfx-tip-popover"
                        role="dialog"
                        aria-label={shownTitle}
                        tabIndex={-1}
                        style={popupStyle}
                        onClick={event => event.stopPropagation()}
                        onMouseDown={event => event.stopPropagation()}
                        onKeyDown={event => {
                            event.stopPropagation();
                            if (event.key === "Escape") {
                                setOpen(false);
                                rootRef.current?.focus();
                            }
                        }}
                    >
                        <div className="nlfx-tip-title">{shownTitle}</div>
                        {body ? <div className="nlfx-tip-body" style={{ whiteSpace: "pre-wrap" }}>{body}</div> : null}
                    </div>,
                    host,
                )
                : null}
        </>
    );
}
