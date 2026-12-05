import React from "react";
import { cn } from "../../utils/cn";
import { guardImeKeys } from "../../utils/imeComposition";
import { CONTROL_SIZE_CLASS, type ControlSize } from "./controlSize";
import { translate } from "@/lib/i18n";

export type InputVariant = "default" | "error" | "success";
export type InputSize = ControlSize;

export interface BaseInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> {
    variant?: InputVariant;
    size?: InputSize;
    fullWidth?: boolean;
    leftIcon?: React.ReactNode;
    rightIcon?: React.ReactNode;
    onRightIconClick?: () => void;
    /**
     * Accessible name for the right-icon button. An icon-only button has no text to derive a name
     * from, so without this it reaches assistive tech unnamed - pass one whenever the icon is
     * clickable.
     */
    rightIconLabel?: string;
    /**
     * A short unit drawn inside the field's right edge (`ms`, `%`, `px`). Text, not a control: it
     * is not clickable and does not take focus. Inside rather than beside the field, so a field
     * with a unit is as wide as one without and a column of them shares one right edge.
     */
    suffix?: React.ReactNode;
}

const variantStyles: Record<InputVariant, string> = {
    default: "border-edge-strong focus:border-primary",
    error: "border-danger/50 focus:border-danger",
    success: "border-success/50 focus:border-success",
};

const sizeStyles = CONTROL_SIZE_CLASS;

/**
 * A textarea is the one control that must NOT take the shared height floor: its
 * height comes from `rows`, and the padding is what a multi-line box needs to
 * read, not a leftover from centring one line.
 */
const textAreaSizeStyles: Record<InputSize, string> = {
    sm: "px-2 py-1 text-xs",
    md: "px-3 py-2 text-sm",
    lg: "px-4 py-2 text-base",
};

/** Icon inset, matching each size's own padding so the icon sits where text would. */
const leftIconInsetStyles: Record<InputSize, string> = {
    sm: "pl-2",
    md: "pl-3",
    lg: "pl-4",
};

const rightIconInsetStyles: Record<InputSize, string> = {
    sm: "pr-2",
    md: "pr-3",
    lg: "pr-4",
};

/**
 * Text gutter when an icon is present: the icon's inset, plus its box, plus a
 * gap. These MUST be merged after `sizeStyles` - `cn` is tailwind-merge, so the
 * size's `px-*` beats an earlier `pl-*`/`pr-*` and would collapse the gutter,
 * dropping the text straight under the icon.
 */
const leftIconGutterStyles: Record<InputSize, string> = {
    sm: "pl-7",
    md: "pl-9",
    lg: "pl-11",
};

const rightIconGutterStyles: Record<InputSize, string> = {
    sm: "pr-7",
    md: "pr-9",
    lg: "pr-11",
};

/** Text gutter for a `suffix`: wide enough for a three-letter unit (`min`) at each size. */
const suffixGutterStyles: Record<InputSize, string> = {
    sm: "pr-9",
    md: "pr-11",
    lg: "pr-12",
};

const inputBase = "w-full bg-fill-subtle border rounded-md text-fg placeholder-fg-subtle "
    + "focus:outline-none transition-all duration-150 ease-out "
    + "disabled:opacity-50 disabled:cursor-not-allowed cursor-text";

/**
 * Text input component with VS Code-like styling
 */
export function Input({
    variant = "default",
    size = "md",
    className = "",
    fullWidth = false,
    leftIcon,
    rightIcon,
    onRightIconClick,
    rightIconLabel,
    suffix,
    onKeyDown,
    ...props
}: BaseInputProps) {
    return (
        <div className={cn("relative", fullWidth && "w-full")}>
            {leftIcon && (
                <div className={cn(
                    "absolute inset-y-0 left-0 flex items-center pointer-events-none",
                    leftIconInsetStyles[size],
                )}>
                    <div className="text-fg-muted">{leftIcon}</div>
                </div>
            )}
            <input
                className={cn(
                    inputBase,
                    variantStyles[variant],
                    sizeStyles[size],
                    // After sizeStyles on purpose - see the gutter maps above.
                    leftIcon && leftIconGutterStyles[size],
                    rightIcon && rightIconGutterStyles[size],
                    suffix != null && !rightIcon && suffixGutterStyles[size],
                    className,
                )}
                {...props}
                // Enter, Escape and the arrows belong to the candidate window while an input method
                // is composing, so a caller that commits on Enter or cancels on Escape never sees
                // them: the field would otherwise submit half-converted kana, or throw the
                // conversion away, on the keystroke that was meant to finish the word.
                onKeyDown={guardImeKeys(onKeyDown)}
            />
            {suffix != null && !rightIcon && (
                <span
                    aria-hidden
                    className={cn(
                        "pointer-events-none absolute inset-y-0 right-0 flex items-center text-xs text-fg-subtle",
                        rightIconInsetStyles[size],
                        props.disabled && "opacity-50",
                    )}
                >
                    {suffix}
                </span>
            )}
            {rightIcon && (
                <div className={cn(
                    "absolute inset-y-0 right-0 flex items-center",
                    rightIconInsetStyles[size],
                )}>
                    <button
                        type="button"
                        onClick={onRightIconClick}
                        data-tip={rightIconLabel}
                        aria-label={rightIconLabel}
                        className="text-fg-muted hover:text-fg transition-colors cursor-default"
                    >
                        {rightIcon}
                    </button>
                </div>
            )}
        </div>
    );
}

/**
 * Multi-line text area component
 */
export function TextArea({
    variant = "default",
    size = "md",
    className = "",
    fullWidth = false,
    rows = 3,
    onKeyDown,
    ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
    variant?: InputVariant;
    size?: InputSize;
    fullWidth?: boolean;
    rows?: number;
}) {
    return (
        <textarea
            rows={rows}
            className={cn(
                inputBase,
                "resize-vertical",
                variantStyles[variant],
                textAreaSizeStyles[size],
                fullWidth && "w-full",
                className,
            )}
            {...props}
            onKeyDown={guardImeKeys(onKeyDown)}
        />
    );
}

/**
 * Search input with built-in search icon.
 *
 * With text in it, it shows a clear button and Escape empties it, as the asset panel's and the
 * Search panel's boxes always did; the dictionary's, the build report's and the voice table's had
 * neither, so the same gesture worked in some search boxes and not in others. Escape on an empty
 * box is left to whatever is around it (closing a dialog, leaving a panel).
 */
export function SearchInput({
    size = "md",
    className = "",
    fullWidth = false,
    onKeyDown,
    ...props
}: Omit<BaseInputProps, "leftIcon" | "rightIcon" | "onRightIconClick">) {
    const hasText = typeof props.value === "string" && props.value.length > 0;
    const clear = () => {
        props.onChange?.({ target: { value: "" }, currentTarget: { value: "" } } as React.ChangeEvent<HTMLInputElement>);
    };
    return (
        <Input
            size={size}
            fullWidth={fullWidth}
            className={className}
            onKeyDown={event => {
                onKeyDown?.(event);
                if (!event.defaultPrevented && event.key === "Escape" && hasText && props.onChange) {
                    event.preventDefault();
                    event.stopPropagation();
                    clear();
                }
            }}
            rightIcon={hasText && props.onChange ? (
                <svg className={size === "sm" ? "w-3 h-3" : "w-3.5 h-3.5"} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
            ) : undefined}
            onRightIconClick={hasText && props.onChange ? clear : undefined}
            rightIconLabel={hasText && props.onChange ? translate("common.clear") : undefined}
            leftIcon={
                <svg
                    className={size === "sm" ? "w-3.5 h-3.5" : "w-4 h-4"}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
            }
            {...props}
        />
    );
}

/**
 * Input with label component
 */
export function InputGroup({
    label,
    error,
    helper,
    required,
    className = "",
    children,
}: {
    label?: string;
    error?: string;
    helper?: string;
    required?: boolean;
    className?: string;
    children: React.ReactNode;
}) {
    const generatedId = React.useId();
    const inputVariant = error ? "error" : "default";
    const child = React.isValidElement<{ id?: string; variant?: InputVariant }>(children) ? children : null;
    const inputId = child?.props.id ?? generatedId;

    return (
        <div className={cn("space-y-1", className)}>
            {label && (
                <label htmlFor={inputId} className="block text-sm font-medium text-fg">
                    {label}
                    {required && <span className="text-danger ml-1">*</span>}
                </label>
            )}
            <div>
                {child
                    ? React.cloneElement(child, { variant: inputVariant, ...(label ? { id: inputId } : {}) })
                    : children
                }
            </div>
            {error && (
                <p className="text-xs text-danger">{error}</p>
            )}
            {helper && !error && (
                <p className="text-xs text-fg-muted">{helper}</p>
            )}
        </div>
    );
}
