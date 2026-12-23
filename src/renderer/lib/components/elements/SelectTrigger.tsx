/**
 * What a closed select and a closed combobox look like: the classes of the box and what is drawn
 * inside it.
 *
 * A module of its own, importing nothing but React, the chevron and class helpers, because it is
 * drawn from two places. `Select` and `Combobox` (Select.tsx) use it for their triggers. A plugin
 * that runs in a frame of its own draws the same closed control inside its view, and Studio draws
 * the real, open one over it while the list is showing (lib/plugins/realm/frame/standIns.tsx) - so
 * the two have to be the same pixels, which they are by being the same code.
 */

import React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "../../utils/cn";
import { CONTROL_SIZE_CLASS, type ControlSize } from "./controlSize";

export const SELECT_VARIANT_CLASS = {
    default: "border-edge-strong hover:border-edge-strong focus:border-primary",
    ghost: "border-transparent hover:border-transparent focus:border-transparent",
    error: "border-danger/50 hover:border-danger/70 focus:border-danger",
    success: "border-success/50 hover:border-success/70 focus:border-success",
};

export type SelectVariant = keyof typeof SELECT_VARIANT_CLASS;

/** Classes for the `Button` a select's trigger is. */
export function selectTriggerClass(options: { variant: SelectVariant; size: ControlSize; open: boolean }): string {
    const { variant, size, open } = options;
    return cn(
        // `border` is load-bearing and was missing: the variant classes only ever set a border
        // *colour*, and preflight zeroes every border width, so the trigger drew no border at
        // all - leaving it a flat fill 2px shorter than the `Input` it sits beside, with no
        // outline to read as a field.
        "min-w-0 justify-between border",
        variant === "ghost" ? "bg-transparent hover:bg-fill" : "bg-fill-subtle hover:bg-fill",
        SELECT_VARIANT_CLASS[variant],
        CONTROL_SIZE_CLASS[size],
        open && (variant === "ghost" ? "bg-fill" : "border-primary ring-2 ring-primary/20"),
    );
}

export type SelectTriggerBodyProps = {
    /** The chosen option's words; absent when nothing is chosen, and the placeholder is shown. */
    label?: string;
    secondaryLabel?: string;
    icon?: React.ReactNode;
    placeholder: string;
    open: boolean;
};

/** What a select's trigger holds: the chosen option, or the placeholder, and the chevron. */
export function SelectTriggerBody({ label, secondaryLabel, icon, placeholder, open }: SelectTriggerBodyProps) {
    const chosen = label !== undefined;
    return (
        <>
            <span
                className={cn(
                    "flex min-w-0 flex-1 items-center gap-2 text-left",
                    chosen ? "text-fg" : "text-fg-muted",
                )}
            >
                {chosen && icon ? (
                    <span className="shrink-0 text-fg-muted">{icon}</span>
                ) : null}
                <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                    <span className="truncate">{chosen ? label : placeholder}</span>
                    {chosen && secondaryLabel ? (
                        <span className="shrink-0 text-2xs text-fg-subtle">
                            {secondaryLabel}
                        </span>
                    ) : null}
                </span>
            </span>
            <ChevronDown
                className={cn(
                    "h-4 w-4 shrink-0 text-fg-muted transition-transform duration-150",
                    open && "rotate-180",
                )}
            />
        </>
    );
}

/** Classes for the box a combobox's input sits in. */
export function comboboxBoxClass(options: { variant: SelectVariant; size: ControlSize; open: boolean }): string {
    const { variant, size, open } = options;
    return cn(
        // The box owns the size; the input inside owns none of it. Applying the size
        // classes to both stacked their paddings, so a `md` combobox stood 54px tall
        // against a 36px select - the widest miss of the whole scale.
        "relative flex items-center bg-fill-subtle border rounded-md",
        SELECT_VARIANT_CLASS[variant],
        CONTROL_SIZE_CLASS[size],
        // Room for the chevron parked in the right inset.
        "pr-8",
        open && "border-primary ring-1 ring-primary/30 shadow-lg shadow-primary/10",
    );
}

/** Classes for a combobox's input, which is only words: the box around it is the field. */
export function comboboxInputClass(hasValue: boolean): string {
    return cn(
        "w-full min-w-0 bg-transparent p-0 text-inherit placeholder-fg-subtle",
        "focus:outline-none",
        hasValue ? "text-fg" : "text-fg-muted",
    );
}

/** The chevron parked in a combobox's right inset. */
export function ComboboxChevron({ open }: { open: boolean }) {
    return (
        <div className="pointer-events-none absolute inset-y-0 right-0 pr-3 flex items-center">
            <ChevronDown
                className={cn(
                    "w-4 h-4 text-fg-muted transition-transform duration-150",
                    open && "rotate-180",
                )}
            />
        </div>
    );
}

/**
 * Option group for select components
 */
export function SelectGroup({
    label,
    children,
    className = "",
}: {
    label: string;
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <div className={className}>
            <div className="px-3 py-1 text-xs font-semibold text-fg">
                {label}
            </div>
            <div className="mb-1">
                {children}
            </div>
        </div>
    );
}
