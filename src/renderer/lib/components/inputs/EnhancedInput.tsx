import {
    useState,
    useCallback,
    useMemo,
    useEffect,
    useLayoutEffect,
    useRef,
    type ChangeEvent,
    type FocusEvent,
    type MouseEvent,
    type PointerEvent,
    type InputHTMLAttributes,
    type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useFloatingLayer } from "../layout/floatingLayer";
import { useTranslation } from "@/lib/i18n";
import { cn } from "../../utils/cn";
import { guardImeKeys } from "@/lib/utils/imeComposition";
import { CONTROL_FIXED_HEIGHT_CLASS, CONTROL_TEXT_CLASS, type ControlSize } from "@/lib/components/elements/controlSize";

export interface EnhancedInputProps
    // `size` is taken from the native attribute (a character count nothing here sets) and given to
    // the shared scale, exactly as `Input` does - the two fields must answer the same word.
    extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "size"> {
    value: string;
    onChange: (value: string) => void;
    unit?: string;
    leftIcon?: ReactNode;
    /**
     * Height and type scale, on the one shared scale (`docs/design-system.md` §3).
     *
     * `md` by default, which is what every dialog and property field wants. `sm` is for the dense
     * inspector rows, where the field shares a line with a `size="sm"` select - and it has to be a
     * prop rather than a `className`, because the fixed height this control needs against a flex
     * parent is not something a caller's `min-h-*` can merge away.
     */
    size?: ControlSize;
    className?: string;
    inputClassName?: string;
    precision?: number | null;
    selectAllOnFocus?: boolean;
    popoverWhenNarrow?: boolean;
    popoverThreshold?: number;
    /** When the narrow-column popover portal is used, set stacking above parent overlays (e.g. nested inspector popovers). */
    popoverZIndex?: number;
    /**
     * Makes the leading icon a scrub handle: pressed and dragged sideways, it changes the value, as
     * the axis letters in a design tool's inspector do. The caller does the arithmetic.
     */
    onLeftIconPointerDown?: (event: PointerEvent<HTMLSpanElement>) => void;
}

/**
 * Enhanced input that can show a unit suffix, a leading icon, and hides the unit while focused.
 */
export function EnhancedInput({
    value,
    onChange,
    unit,
    leftIcon,
    size = "md",
    className = "",
    inputClassName = "",
    onFocus,
    onBlur,
    precision,
    selectAllOnFocus = false,
    popoverWhenNarrow = false,
    popoverThreshold = 112,
    popoverZIndex,
    onKeyDown,
    onLeftIconPointerDown,
    ...rest
}: EnhancedInputProps) {
    const { t } = useTranslation();
    const [hasFocus, setHasFocus] = useState(false);
    const [isPopoverOpen, setIsPopoverOpen] = useState(false);
    const [containerWidth, setContainerWidth] = useState<number | null>(null);
    const [popoverPosition, setPopoverPosition] = useState({ left: 0, top: 0, width: 220 });
    const containerRef = useRef<HTMLButtonElement | HTMLDivElement | null>(null);
    const panelRef = useRef<HTMLDivElement | null>(null);
    const popoverInputRef = useRef<HTMLInputElement | null>(null);
    // The popover is the field itself, widened: focus goes straight into its input, Escape closes it
    // and nothing under it, and focus comes back to the collapsed trigger.
    useFloatingLayer({
        open: isPopoverOpen,
        onClose: () => setIsPopoverOpen(false),
        panelRef,
        ownerRefs: [containerRef],
        initialFocus: popoverInputRef,
    });
    const roundingPrecision = precision ?? null;
    const displayValue = useMemo(() => {
        if (hasFocus) {
            return value;
        }
        if (roundingPrecision !== null && typeof roundingPrecision === "number") {
            const parsed = Number.parseFloat(value);
            if (Number.isFinite(parsed)) {
                // Rounded, not padded: "1920.00" cuts the field short where "1920" fits.
                return String(Number(parsed.toFixed(roundingPrecision)));
            }
        }
        return value;
    }, [hasFocus, roundingPrecision, value]);
    // Do not gate on hasFocus: focusing the popover input must keep this true, otherwise
    // shouldUsePopover flips off, the close-on-false effect runs, and the popover vanishes.
    const shouldUsePopover =
        popoverWhenNarrow &&
        containerWidth !== null &&
        containerWidth < popoverThreshold;

    const handleChange = useCallback(
        (event: ChangeEvent<HTMLInputElement>) => {
            onChange(event.target.value);
        },
        [onChange]
    );

    // Select-all belongs to arriving in the field, not to every click in it: once it is focused, a
    // click places the caret, and a drag selects part of the number.
    const selectOnNextMouseUp = useRef(false);
    const handleFocus = useCallback(
        (event: FocusEvent<HTMLInputElement>) => {
            setHasFocus(true);
            if (selectAllOnFocus) {
                selectOnNextMouseUp.current = true;
                setTimeout(() => event.target.select(), 0);
            }
            onFocus?.(event);
        },
        [onFocus, selectAllOnFocus]
    );

    const handleMouseUp = useCallback(
        (event: MouseEvent<HTMLInputElement>) => {
            if (selectAllOnFocus && selectOnNextMouseUp.current) {
                selectOnNextMouseUp.current = false;
                event.preventDefault();
                event.currentTarget.select();
            }
        },
        [selectAllOnFocus]
    );

    const handleBlur = useCallback(
        (event: FocusEvent<HTMLInputElement>) => {
            setHasFocus(false);
            onBlur?.(event);
        },
        [onBlur]
    );
    const setContainerElement = useCallback((node: HTMLButtonElement | HTMLDivElement | null) => {
        containerRef.current = node;
        if (node) {
            setContainerWidth(node.getBoundingClientRect().width);
        }
    }, []);

    const closePopover = useCallback(() => {
        setIsPopoverOpen(false);
    }, []);

    const openPopover = useCallback(() => {
        if (rest.disabled || rest.readOnly) {
            return;
        }
        setIsPopoverOpen(true);
    }, [rest.disabled, rest.readOnly]);

    useEffect(() => {
        const node = containerRef.current;
        if (!node || typeof ResizeObserver === "undefined") {
            return;
        }

        const updateWidth = () => {
            setContainerWidth(node.getBoundingClientRect().width);
        };

        updateWidth();
        const observer = new ResizeObserver(() => updateWidth());
        observer.observe(node);
        return () => observer.disconnect();
    }, [shouldUsePopover]);

    useEffect(() => {
        if (!shouldUsePopover) {
            setIsPopoverOpen(false);
        }
    }, [shouldUsePopover]);

    useLayoutEffect(() => {
        if (!isPopoverOpen || !containerRef.current) {
            return;
        }

        const updatePosition = () => {
            if (!containerRef.current) {
                return;
            }
            const rect = containerRef.current.getBoundingClientRect();
            const panelHeight = panelRef.current?.getBoundingClientRect().height ?? 64;
            const viewportPadding = 8;
            const desiredWidth = Math.max(rect.width, 220);
            const width = Math.min(desiredWidth, window.innerWidth - viewportPadding * 2);
            let left = rect.left;
            let top = rect.bottom + 6;

            if (left + width > window.innerWidth - viewportPadding) {
                left = window.innerWidth - width - viewportPadding;
            }
            if (left < viewportPadding) {
                left = viewportPadding;
            }
            if (top + panelHeight > window.innerHeight - viewportPadding) {
                top = rect.top - panelHeight - 6;
            }
            if (top < viewportPadding) {
                top = viewportPadding;
            }

            setPopoverPosition({ left, top, width });
        };

        updatePosition();
        window.addEventListener("resize", updatePosition);
        window.addEventListener("scroll", updatePosition, true);
        return () => {
            window.removeEventListener("resize", updatePosition);
            window.removeEventListener("scroll", updatePosition, true);
        };
    }, [isPopoverOpen]);

    useEffect(() => {
        if (!isPopoverOpen) {
            return;
        }

        const handleClickOutside = (event: globalThis.MouseEvent) => {
            const target = event.target as Node | null;
            if (!target) {
                return;
            }
            if (containerRef.current?.contains(target) || panelRef.current?.contains(target)) {
                return;
            }
            closePopover();
        };

        const listenerTimer = setTimeout(() => {
            document.addEventListener("mousedown", handleClickOutside, true);
        }, 0);

        return () => {
            clearTimeout(listenerTimer);
            document.removeEventListener("mousedown", handleClickOutside, true);
        };
    }, [closePopover, isPopoverOpen]);

    // The icon sits at `left-2` and is 16px wide, a unit at `right-2` is a short word ("px", "%",
    // "°"): 32px clears either with 8px to spare. These were 40px a side, which in a half-width
    // field with both left 32px for the number, and "300.00" showed as "30...".
    const paddingLeftClass = leftIcon ? "pl-8" : "pl-3";
    const paddingRightClass = unit ? "pr-8" : "pr-3";
    // Match width/layout of `type="number"` when callers use `type="text"` + inputMode for empty-safe controlled values.
    const useNumericChrome =
        rest.type === "number" ||
        rest.inputMode === "numeric" ||
        rest.inputMode === "decimal";
    const numberNoSpinnerClass = useNumericChrome
        ? "[appearance:textfield] [-moz-appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
        : "";
    const rootClassName = cn(
        // The height is stated twice over on purpose - see `CONTROL_FIXED_HEIGHT_CLASS`. It used to
        // read `min-h-[34px]`, a number off the scale that callers then copied into their own lists.
        "relative flex min-w-0 max-w-full items-center bg-surface-raised border border-edge rounded-md overflow-hidden",
        CONTROL_FIXED_HEIGHT_CLASS[size],
        CONTROL_TEXT_CLASS[size],
        "focus-within:border-primary/70 transition focus-within:ring-1 focus-within:ring-primary/30",
        className,
    );
    const inputElementClassName = cn(
        "min-w-0 flex-1 h-full bg-transparent border-none placeholder:text-fg-subtle text-fg focus:outline-none leading-none overflow-x-auto whitespace-nowrap",
        numberNoSpinnerClass,
        paddingLeftClass,
        paddingRightClass,
        inputClassName,
    );
    const hasDisplayText = displayValue.length > 0;
    // The collapsed trigger stands in for the input, but the caller's `aria-label` rides on
    // `rest` and so only ever reaches the input inside the popover — which does not exist until
    // the popover is opened. Without this the trigger has no accessible name at all: assistive
    // technology reads an unnamed button, and acceptance runs that locate controls by name
    // (rather than by coordinates, which shift whenever a layout changes) cannot reach it.
    // `placeholder` is the fallback because it is what the trigger already shows when empty;
    // with neither, the button stays unnamed rather than being given an invented name.
    // `aria-labelledby` is forwarded alongside for the same reason: it is a reference, so both
    // the trigger and the popover input may point at the caller's one label element.
    const triggerLabel = rest["aria-label"] ?? rest.placeholder;

    if (shouldUsePopover) {
        const popoverContent =
            isPopoverOpen && typeof document !== "undefined"
                ? createPortal(
                      <div
                          ref={panelRef}
                          className={cn(
                              "fixed rounded-xl border border-edge bg-surface-raised p-2 shadow-2xl",
                              popoverZIndex === undefined && "z-[70]",
                          )}
                          style={{
                              left: popoverPosition.left,
                              top: popoverPosition.top,
                              width: popoverPosition.width,
                              maxWidth: "calc(100vw - 16px)",
                              ...(popoverZIndex !== undefined ? { zIndex: popoverZIndex } : {}),
                          }}
                          onMouseDown={(event) => event.stopPropagation()}
                      >
                          <div className={rootClassName}>
                              {leftIcon && (
                                  <span className="absolute left-2 text-fg-muted pointer-events-none flex items-center">
                                      {leftIcon}
                                  </span>
                              )}
                              <input
                                  ref={popoverInputRef}
                                  value={displayValue}
                                  onChange={handleChange}
                                  onFocus={handleFocus}
                                  onBlur={handleBlur}
                                  onMouseUp={handleMouseUp}
                                  className={inputElementClassName}
                                  {...rest}
                                  onKeyDown={guardImeKeys(onKeyDown)}
                              />

                              {unit && !hasFocus && (
                                  <span className="absolute right-2 text-xs text-fg-subtle pointer-events-none select-none">
                                      {unit}
                                  </span>
                              )}
                          </div>
                      </div>,
                      document.body
                  )
                : null;

        return (
            <>
                <button
                    ref={setContainerElement}
                    type="button"
                    onClick={isPopoverOpen ? closePopover : openPopover}
                    disabled={rest.disabled || rest.readOnly}
                    className={rootClassName}
                    aria-label={triggerLabel}
                    aria-labelledby={rest["aria-labelledby"]}
                    data-tip={hasDisplayText ? displayValue : rest.placeholder}
                >
                    {leftIcon && (
                        <span className="absolute left-2 text-fg-muted pointer-events-none flex items-center">
                            {leftIcon}
                        </span>
                    )}
                    <span
                        className={cn(
                            "min-w-0 flex-1 truncate text-left leading-none",
                            hasDisplayText ? "text-fg" : "text-fg-subtle",
                            paddingLeftClass,
                            paddingRightClass,
                        )}
                    >
                        {hasDisplayText ? displayValue : rest.placeholder ?? t("dialogs.input.editValue")}
                    </span>
                    {unit && hasDisplayText && (
                        <span className="absolute right-2 text-xs text-fg-subtle pointer-events-none select-none">
                            {unit}
                        </span>
                    )}
                </button>
                {popoverContent}
            </>
        );
    }

    return (
        <div
            ref={setContainerElement}
            className={rootClassName}
        >
            {leftIcon && (
                <span
                    className={cn(
                        "absolute left-2 text-fg-muted flex items-center",
                        onLeftIconPointerDown && !rest.disabled && !rest.readOnly
                            ? "cursor-ew-resize hover:text-fg"
                            : "pointer-events-none",
                    )}
                    onPointerDown={onLeftIconPointerDown && !rest.disabled && !rest.readOnly ? onLeftIconPointerDown : undefined}
                >
                    {leftIcon}
                </span>
            )}

            <input
                value={displayValue}
                onChange={handleChange}
                onFocus={handleFocus}
                onBlur={handleBlur}
                onMouseUp={handleMouseUp}
                className={inputElementClassName}
                {...rest}
                // A composing input method owns Enter, Escape and the arrows; the caller's handler
                // only hears the keys the author actually meant for it.
                onKeyDown={guardImeKeys(onKeyDown)}
            />

            {unit && !hasFocus && (
                <span className="absolute right-2 text-xs text-fg-subtle pointer-events-none select-none">
                    {unit}
                </span>
            )}
        </div>
    );
}
