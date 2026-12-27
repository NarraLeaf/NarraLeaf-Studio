import React, { useState, useRef, useEffect, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { useFloatingLayer } from "../layout/floatingLayer";
import { useFloatingPortalTarget } from "../layout/floatingPortalTarget";
import { Check } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import type { TranslationKey } from "@shared/i18n";
import { Button } from "./Button";
import { InspectOnlyButton } from "./InspectOnlyButton";
import { type ControlSize } from "./controlSize";
import { cn } from "../../utils/cn";
import { useMixedValue, type MixedValue } from "./mixedValue";
import { useHostWindow } from "../layout/hostWindow";
import {
    ComboboxChevron,
    SelectTriggerBody,
    comboboxBoxClass,
    comboboxInputClass,
    selectTriggerClass,
} from "./SelectTrigger";

export interface SelectOption {
    value: string | number;
    /** Static label. Prefer `labelKey` for localized options; one of the two must be set. */
    label?: string;
    /** i18n key; when set it is resolved at render (falls back to `label`). */
    labelKey?: TranslationKey;
    secondaryLabel?: string;
    disabled?: boolean;
    icon?: React.ReactNode;
}

export type SelectMenuPlacement = "auto" | "above" | "below";

export interface SelectProps {
    /** Identifies the trigger for a field label. */
    id?: string;
    options: SelectOption[];
    value?: string | number;
    onChange?: (value: string | number) => void;
    placeholder?: string;
    disabled?: boolean;
    size?: ControlSize;
    variant?: "default" | "ghost" | "error" | "success";
    fullWidth?: boolean;
    className?: string;
    /** Multiple mode: option clicks toggle membership and keep the menu open. */
    multiple?: boolean;
    /** Controlled selected values for a multiple select. Prefer this over `value` when `multiple` is set. */
    values?: ReadonlyArray<string | number>;
    /** Reports the next selected set for a multiple select. */
    onValuesChange?: (values: Array<string | number>) => void;
    /** Trigger text for a multiple select with no explicit or complete selection. */
    allLabel?: string;
    /** Optional bulk action at the top of a multiple menu. */
    selectAllLabel?: string;
    /** Shown in place of {@link selectAllLabel} once at least one value is selected. */
    deselectAllLabel?: string;
    /** Render the menu in a document.body portal (avoids overflow clipping from ancestors). */
    portalMenu?: boolean;
    /** Where to open the menu; "auto" picks based on viewport space when not portaled, or when portaled. */
    menuPlacement?: SelectMenuPlacement;
    /** Extra class names applied to the dropdown menu panel. */
    menuClassName?: string;
    /** Extra data attributes applied to the dropdown menu panel. Useful when a portaled menu belongs to another surface. */
    menuDataAttributes?: Record<`data-${string}`, string | undefined>;
    /** Optional z-index override for the dropdown menu panel. */
    menuZIndex?: number;
    /**
     * The widest a portaled menu grows to fit its options, in pixels. The trigger's own width is
     * still the least it is; options wider than this truncate. Unset, the window is the bound.
     */
    portalMenuMaxWidth?: number;
    /**
     * Accessible name for the trigger.
     *
     * The trigger's own text is the *selected value*, not what the value means, so a select whose
     * visible label lives in a row header beside it reaches assistive tech announcing "Voice" with
     * no clue that the question was "routes into". Pass the row's title.
     */
    ariaLabel?: string;
    /**
     * Not a prop: the spelling that silently did nothing, declared so it fails to compile.
     *
     * This component destructures a fixed prop list and has no rest spread, so `aria-label` was
     * dropped at the boundary - and TypeScript could not say so, because JSX skips excess-property
     * checks on hyphenated attribute names. Five call sites reached assistive tech announcing only
     * their current value before anyone noticed. `never` turns the next one into a compile error
     * that names the right prop.
     */
    "aria-label"?: never;
    /**
     * This select changes what is SHOWN and writes nothing.
     *
     * The trigger and the option rows are then rendered through {@link InspectOnlyButton}, so an
     * ancestor read-only clamp - the `disabled` `<fieldset>` a frozen workspace puts around an
     * inspector field - does not reach them. Only for a select whose `onChange` is view state:
     * getting it wrong offers a write inside a frozen project.
     */
    inspectOnly?: boolean;
    /**
     * This select normally writes, but right now it may only be read.
     *
     * **Open, not shut.** `disabled` is the obvious treatment and it is the wrong one here: a
     * dropdown that cannot be opened hides its option list, and on a frozen project that list is
     * project data the author came to look at - which keys exist, which states this element has,
     * what the choices even were. So the trigger still opens (through {@link InspectOnlyButton}, so
     * an ancestor clamp cannot reach it either), the menu still renders with the current value
     * marked, and every row is inert.
     *
     * Different from {@link inspectOnly}, which is for a select whose `onChange` never writes at
     * all and whose rows therefore stay live.
     */
    readOnly?: boolean;
    /** Set when what this chooses is held differently by several things. Absent: what the scope says. */
    mixed?: MixedValue | null;
    /**
     * Start with the list showing. For a select that is put on screen *because* its list was asked
     * for - the one Studio draws over a plugin's view while the plugin's own closed select is
     * pressed - and not for an ordinary field, which opens when the author opens it.
     */
    defaultOpen?: boolean;
    /** Told when the list opens and when it closes, whichever way it closed. */
    onOpenChange?: (open: boolean) => void;
}

/** Calls `onOpenChange` when `open` changes, and not for the value it starts with. */
function useOpenChange(open: boolean, onOpenChange: ((open: boolean) => void) | undefined): void {
    const listener = useRef(onOpenChange);
    listener.current = onOpenChange;
    const last = useRef(open);
    useEffect(() => {
        if (last.current !== open) {
            last.current = open;
            listener.current?.(open);
        }
    }, [open]);
}

const SELECT_MENU_GAP_PX = 4;
/** The rows of an open menu, including a multiple select's bulk action, for `useFloatingLayer`'s keyboard walk. */
const SELECT_OPTION_SELECTOR = "[data-select-option], [data-select-bulk]";
/** Tailwind max-h-60 */
const SELECT_MENU_MAX_HEIGHT_PX = 240;

/**
 * Horizontal bounds an open menu has to stay inside: the viewport, tightened by every ancestor
 * that would clip it.
 *
 * The viewport alone is not the answer for a menu that is not portaled. A settings row puts its
 * control hard against the right edge of a panel that scrolls (`overflow-y-auto`, which makes the
 * other axis `auto` too) inside a window shell that hides its overflow - so a menu growing
 * rightwards is cut off, or grows a horizontal scrollbar, long before it reaches the window edge.
 */
function clippingBounds(node: HTMLElement): { left: number; right: number } {
    // Measured in the node's OWN window: a menu inside a detached editor is clipped by that
    // window's viewport, and this module's `window` is the one it was loaded in.
    const view = node.ownerDocument.defaultView ?? window;
    let left = 0;
    let right = view.innerWidth;
    let parent = node.parentElement;
    while (parent) {
        const style = view.getComputedStyle(parent);
        if (style.overflowX !== "visible" || style.overflowY !== "visible") {
            const rect = parent.getBoundingClientRect();
            left = Math.max(left, rect.left);
            right = Math.min(right, rect.right);
        }
        parent = parent.parentElement;
    }
    return { left, right };
}

/**
 * How wide the menu wants to be, measured with any clamp lifted.
 *
 * Reading the clamped box back would be self-referential: the width we already imposed would look
 * like the width the content asked for, and the side the menu is pinned to would flip back and
 * forth on every scroll event.
 */
function measureNaturalWidth(node: HTMLElement): number {
    const previous = node.style.maxWidth;
    const previousWidth = node.style.width;
    node.style.maxWidth = "none";
    node.style.width = "max-content";
    const width = node.getBoundingClientRect().width;
    node.style.maxWidth = previous;
    node.style.width = previousWidth;
    return width;
}

type PortalMenuOptions = {
    open: boolean;
    triggerRef: React.RefObject<HTMLElement | null>;
    menuRef: React.RefObject<HTMLElement | null>;
    placement: SelectMenuPlacement;
    zIndex?: number;
    /** The widest the menu grows to fit its contents; its trigger's width is still the least. */
    maxWidth?: number;
    /** Changes when what the menu holds does, so that it is measured and placed again. */
    contents: string;
};

/**
 * Where a menu portaled out of its trigger goes: against the trigger, on the side with room for it,
 * and against it still as the window or anything in it scrolls. Empty while it is closed.
 */
function usePortalMenuStyle({ open, triggerRef, menuRef, placement, zIndex, maxWidth, contents }: PortalMenuOptions): React.CSSProperties {
    const hostWindow = useHostWindow();
    const [style, setStyle] = useState<React.CSSProperties>({});
    useEffect(() => {
        if (!open) {
            setStyle({});
        }
    }, [open]);
    useLayoutEffect(() => {
        if (!open) {
            return;
        }
        let naturalWidth: number | null = null;

        const position = () => {
            const trigger = triggerRef.current?.getBoundingClientRect();
            const menuEl = menuRef.current;
            if (!trigger || !menuEl) {
                return;
            }

            const menuHeight = menuEl.getBoundingClientRect().height;
            const spaceBelow = hostWindow.innerHeight - trigger.bottom - SELECT_MENU_GAP_PX;
            const spaceAbove = trigger.top - SELECT_MENU_GAP_PX;

            let openAbove: boolean;
            if (placement === "above") {
                openAbove = true;
            } else if (placement === "below") {
                openAbove = false;
            } else {
                openAbove =
                    menuHeight > spaceBelow && spaceAbove >= Math.min(menuHeight, spaceAbove);
            }

            const available = openAbove ? spaceAbove : spaceBelow;
            const maxHeight = Math.min(
                SELECT_MENU_MAX_HEIGHT_PX,
                Math.max(SELECT_MENU_GAP_PX * 2, available - SELECT_MENU_GAP_PX)
            );

            let top: number;
            if (openAbove) {
                const usedHeight = Math.min(menuHeight || maxHeight, maxHeight);
                top = trigger.top - usedHeight - SELECT_MENU_GAP_PX;
                top = Math.max(SELECT_MENU_GAP_PX, top);
            } else {
                top = trigger.bottom + SELECT_MENU_GAP_PX;
                const bottom = top + Math.min(menuHeight || maxHeight, maxHeight);
                if (bottom > hostWindow.innerHeight - SELECT_MENU_GAP_PX) {
                    top = Math.max(
                        SELECT_MENU_GAP_PX,
                        hostWindow.innerHeight - SELECT_MENU_GAP_PX - Math.min(menuHeight, maxHeight)
                    );
                }
            }

            // Same rule as the non-portal menu: at least the trigger's width, wider when an option
            // needs it. A portaled menu is clipped by nothing but the viewport, so that is the only
            // bound here, and it slides along the edge rather than shrinking when it runs out.
            if (naturalWidth === null) {
                naturalWidth = Math.min(measureNaturalWidth(menuEl), maxWidth ?? Number.POSITIVE_INFINITY);
            }
            const roomRight = hostWindow.innerWidth - trigger.left - SELECT_MENU_GAP_PX;
            const roomLeft = trigger.right - SELECT_MENU_GAP_PX;
            const alignLeft = naturalWidth <= roomRight || roomRight >= roomLeft;
            const width = Math.max(
                trigger.width,
                Math.min(naturalWidth, alignLeft ? roomRight : roomLeft),
            );
            const left = alignLeft
                ? trigger.left
                : Math.max(SELECT_MENU_GAP_PX, trigger.right - width);

            setStyle({
                position: "fixed",
                left,
                width,
                top,
                maxHeight,
                zIndex: zIndex ?? 100,
            });
        };

        position();
        let raf2 = 0;
        const raf1 = requestAnimationFrame(() => {
            raf2 = requestAnimationFrame(position);
        });
        hostWindow.addEventListener("resize", position);
        hostWindow.addEventListener("scroll", position, true);
        return () => {
            cancelAnimationFrame(raf1);
            cancelAnimationFrame(raf2);
            hostWindow.removeEventListener("resize", position);
            hostWindow.removeEventListener("scroll", position, true);
        };
    }, [open, placement, zIndex, maxWidth, contents]);
    return style;
}

/**
 * Select dropdown component with VS Code-like styling
 */
export function Select({
    id,
    options,
    value: ownValue,
    onChange,
    placeholder: ownPlaceholder,
    mixed: ownMixed,
    disabled = false,
    size = "md",
    variant = "default",
    fullWidth = false,
    className = "",
    multiple = false,
    values,
    onValuesChange,
    allLabel,
    selectAllLabel,
    deselectAllLabel,
    portalMenu = false,
    menuPlacement = "auto",
    menuClassName = "",
    menuDataAttributes,
    menuZIndex,
    portalMenuMaxWidth,
    inspectOnly = false,
    readOnly = false,
    ariaLabel,
    defaultOpen = false,
    onOpenChange,
}: SelectProps) {
    // Both modes render the trigger as a span so an ancestor read-only clamp cannot reach it; only
    // `inspectOnly` leaves the rows live.
    const spanTrigger = inspectOnly || readOnly;
    // Menus, outside-click and viewport measurements all belong to the window this control is
    // drawn in, which is a detached editor's when the control sits inside one.
    const hostWindow = useHostWindow();
    const portalTarget = useFloatingPortalTarget();
    const { t, formatList } = useTranslation();
    const mixed = useMixedValue(ownMixed);
    const value = mixed ? undefined : ownValue;
    const placeholder = mixed ? t("properties.layout.mixed") : ownPlaceholder;
    const resolvedPlaceholder = placeholder ?? t("dialogs.select.placeholder");
    const optionLabel = (o: SelectOption) => (o.labelKey ? t(o.labelKey) : o.label ?? "");
    const selectedValues = multiple
        ? values ?? (value === undefined ? [] : [value])
        : value === undefined
          ? []
          : [value];
    const selectedValueSet = new Set(selectedValues);
    const selectionKey = selectedValues.join("\u0000");
    const [isOpen, setIsOpen] = useState(defaultOpen);
    useOpenChange(isOpen, onOpenChange);
    const selectRef = useRef<HTMLDivElement>(null);
    const dropdownRef = useRef<HTMLDivElement | null>(null);
    // Opening moves focus onto the current option, the arrows walk the list, Escape closes the
    // menu and not the dialog or inspector it sits in, and focus comes back to the trigger. Also
    // puts the menu away when its kept-alive tab or panel is hidden, and when the wheel turns
    // outside it: the panel or canvas under the wheel is about to move the trigger.
    useFloatingLayer({
        open: isOpen,
        onClose: () => setIsOpen(false),
        panelRef: dropdownRef,
        ownerRefs: [selectRef],
        itemSelector: SELECT_OPTION_SELECTOR,
        closeOnOutsideWheel: true,
    });
    const [dropdownDirection, setDropdownDirection] = useState<"down" | "up">("down");
    /**
     * Which trigger edge the menu hangs from. The menu is allowed to be wider than the trigger, so
     * it pins to the right edge and grows leftwards where growing rightwards would be clipped.
     */
    const [menuAlign, setMenuAlign] = useState<"left" | "right">("left");
    /** Room the chosen side actually has; a list too wide even for that still truncates. */
    const [menuMaxWidth, setMenuMaxWidth] = useState<number | undefined>(undefined);
    const naturalMenuWidthRef = useRef<number | null>(null);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as Node;
            if (selectRef.current?.contains(target)) {
                return;
            }
            // Portaled menu is outside the trigger subtree
            if (dropdownRef.current?.contains(target)) {
                return;
            }
            setIsOpen(false);
        };

        // `pointerdown` as well: a press whose `pointerdown` is cancelled never produces a
        // `mousedown`, and the blueprint canvas cancels it to pan on Ctrl+drag.
        hostWindow.document.addEventListener("pointerdown", handleClickOutside, true);
        hostWindow.document.addEventListener("mousedown", handleClickOutside, true);
        return () => {
            hostWindow.document.removeEventListener("pointerdown", handleClickOutside, true);
            hostWindow.document.removeEventListener("mousedown", handleClickOutside, true);
        };
    }, []);

    useEffect(() => {
        if (!isOpen) {
            setDropdownDirection("down");
            setMenuAlign("left");
            setMenuMaxWidth(undefined);
            naturalMenuWidthRef.current = null;
        }
    }, [isOpen]);

    useLayoutEffect(() => {
        if (!isOpen || portalMenu) {
            return;
        }
        naturalMenuWidthRef.current = null;

        const updatePlacement = () => {
            if (!selectRef.current || !dropdownRef.current) return;
            const triggerRect = selectRef.current.getBoundingClientRect();
            const dropdownRect = dropdownRef.current.getBoundingClientRect();

            if (menuPlacement === "auto") {
                const spaceBelow = hostWindow.innerHeight - triggerRect.bottom;
                const spaceAbove = triggerRect.top;
                const shouldOpenUp =
                    dropdownRect.height > spaceBelow && spaceAbove >= dropdownRect.height;
                setDropdownDirection(shouldOpenUp ? "up" : "down");
            }

            // The trigger is only as wide as the option that happens to be selected, so a menu
            // locked to that width cuts every longer option down to an ellipsis - which is the one
            // thing an option list may not do, since reading the options is why it is open.
            if (naturalMenuWidthRef.current === null) {
                naturalMenuWidthRef.current = measureNaturalWidth(dropdownRef.current);
            }
            const clip = clippingBounds(dropdownRef.current);
            const roomRight = clip.right - triggerRect.left - SELECT_MENU_GAP_PX;
            const roomLeft = triggerRect.right - clip.left - SELECT_MENU_GAP_PX;
            const alignLeft = naturalMenuWidthRef.current <= roomRight || roomRight >= roomLeft;
            const room = alignLeft ? roomRight : roomLeft;
            setMenuAlign(alignLeft ? "left" : "right");
            // A non-positive room means nothing has been laid out (jsdom, a hidden ancestor);
            // clamping to that would collapse the menu instead of leaving it alone.
            setMenuMaxWidth(room > 0 ? Math.max(triggerRect.width, room) : undefined);
        };

        updatePlacement();
        hostWindow.addEventListener("resize", updatePlacement);
        hostWindow.addEventListener("scroll", updatePlacement, true);
        return () => {
            hostWindow.removeEventListener("resize", updatePlacement);
            hostWindow.removeEventListener("scroll", updatePlacement, true);
        };
    }, [isOpen, portalMenu, menuPlacement, options.length, selectionKey]);

    const portalMenuStyle = usePortalMenuStyle({
        open: isOpen && portalMenu,
        triggerRef: selectRef,
        menuRef: dropdownRef,
        placement: menuPlacement,
        zIndex: menuZIndex,
        maxWidth: portalMenuMaxWidth,
        contents: `${options.length} ${multiple ? selectionKey : value ?? ""}`,
    });

    const selectedOption = options.find(option => option.value === value);
    const selectableOptions = options.filter(option => !option.disabled);
    const selectedOptions = options.filter(option => selectedValueSet.has(option.value));
    const hasExplicitSelection = selectedValues.length > 0;
    const allSelected =
        multiple &&
        selectableOptions.length > 0 &&
        selectableOptions.every(option => selectedValueSet.has(option.value));
    const selectedSummary = multiple
        ? selectedOptions.length === 0
            ? allLabel ?? resolvedPlaceholder
            : allSelected && allLabel
              ? allLabel
              : formatList(selectedOptions.map(optionLabel), { style: "narrow" })
        : selectedOption
          ? optionLabel(selectedOption)
          : resolvedPlaceholder;
    const triggerIconOption = multiple
        ? selectedOptions.length === 1 && (!allSelected || !allLabel)
            ? selectedOptions[0]
            : undefined
        : selectedOption;
    const triggerHasValue = multiple ? !!allLabel || selectedOptions.length > 0 : !!selectedOption;

    const handleOptionClick = (option: SelectOption) => {
        if (option.disabled) return;
        if (readOnly) {
            // The menu is open so the list can be READ; picking is what read-only withholds. Closed
            // rather than left standing, so the click still has the one effect it is allowed.
            setIsOpen(false);
            return;
        }

        if (multiple) {
            const nextValues = selectedValueSet.has(option.value)
                ? selectedValues.filter(entry => entry !== option.value)
                : [...selectedValues, option.value];
            onValuesChange?.(nextValues);
            return;
        }

        mixed?.touch();
        onChange?.(option.value);
        setIsOpen(false);
    };

    const bulkActionLabel = multiple
        ? hasExplicitSelection
            ? deselectAllLabel
            : selectAllLabel
        : undefined;
    const handleBulkActionClick = () => {
        if (readOnly) {
            setIsOpen(false);
            return;
        }
        onValuesChange?.(hasExplicitSelection ? [] : selectableOptions.map(option => option.value));
    };
    const bulkActionClass = cn(
        "sticky top-0 z-10 flex w-full items-center px-3 py-2 text-left text-xs font-medium",
        "border-b border-edge bg-surface-raised transition-colors duration-150",
        readOnly ? "text-fg-muted cursor-default" : "text-primary hover:bg-fill",
    );

    const openMenuDown =
        menuPlacement === "below"
            ? true
            : menuPlacement === "above"
              ? false
              : dropdownDirection === "down";
    const dropdownPanelStyle: React.CSSProperties | undefined = portalMenu
        ? portalMenuStyle
        : {
            maxWidth: menuMaxWidth,
            ...(menuZIndex !== undefined ? { zIndex: menuZIndex } : {}),
        };

    const dropdownPanel = isOpen ? (
        <div
            ref={dropdownRef}
            className={cn(
                "bg-surface-raised border border-edge-strong rounded-md shadow-lg overflow-y-auto",
                // `w-max` rather than `w-full`: an absolutely positioned box with `width: auto`
                // shrinks to fit its containing block - the trigger - which is the width the list
                // must be free to exceed. `min-w-full` keeps it from ever being narrower.
                !portalMenu && "absolute z-50 w-max min-w-full max-h-60",
                !portalMenu && (menuAlign === "right" ? "right-0" : "left-0"),
                !portalMenu && (openMenuDown ? "top-full mt-1" : "bottom-full mb-1"),
                menuClassName,
            )}
            style={dropdownPanelStyle}
            {...menuDataAttributes}
        >
            {multiple && bulkActionLabel && selectableOptions.length > 0 ? (
                spanTrigger ? (
                    <InspectOnlyButton
                        className={bulkActionClass}
                        onClick={handleBulkActionClick}
                        role="button"
                        data-select-bulk=""
                    >
                        {bulkActionLabel}
                    </InspectOnlyButton>
                ) : (
                    <button
                        type="button"
                        className={bulkActionClass}
                        onClick={event => {
                            event.preventDefault();
                            handleBulkActionClick();
                        }}
                        data-select-bulk=""
                    >
                        {bulkActionLabel}
                    </button>
                )
            ) : null}
            <div role="listbox" aria-multiselectable={multiple || undefined}>
                {options.map((option) => {
                    const isSelected = selectedValueSet.has(option.value);
                    const optionClass = cn(
                        "w-full flex items-center gap-2 px-3 py-2 text-left text-sm",
                        "transition-colors duration-150",
                        option.disabled
                            ? "text-fg-subtle cursor-not-allowed"
                            : readOnly
                                // Readable, and visibly not pickable: no hover response, and the muted
                                // tone the rest of Studio uses for text that is there to be read.
                                ? "text-fg-muted cursor-default"
                                : "text-fg hover:bg-fill cursor-default",
                        isSelected && "bg-fill text-fg",
                    );
                    const optionBody = (
                        <>
                            {multiple && (
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border",
                                        isSelected ? "border-primary bg-primary/10" : "border-edge-strong",
                                    )}
                                >
                                    {isSelected && <Check className="h-3 w-3 text-primary" />}
                                </span>
                            )}
                            {option.icon && (
                                <div className="flex-shrink-0 text-fg-muted">{option.icon}</div>
                            )}
                            <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                                <span className="truncate">{optionLabel(option)}</span>
                                {option.secondaryLabel ? (
                                    <span className="shrink-0 text-xs text-fg-subtle">{option.secondaryLabel}</span>
                                ) : null}
                            </span>
                        </>
                    );
                    return spanTrigger ? (
                        <InspectOnlyButton
                            key={option.value}
                            className={optionClass}
                            onClick={() => handleOptionClick(option)}
                            disabled={option.disabled}
                            aria-current={isSelected ? "true" : undefined}
                            role="option"
                            aria-selected={isSelected}
                            data-select-option=""
                        >
                            {optionBody}
                        </InspectOnlyButton>
                    ) : (
                        <button
                            key={option.value}
                            className={optionClass}
                            // `preventDefault` is load-bearing, and not about this button.
                            //
                            // A `Select` nested inside a `<label>` re-opened the instant you picked
                            // something. The label's activation behavior forwards a click to its labeled
                            // control - which is this select's own trigger, the first labelable
                            // descendant - and the guard that should stop it (HTML: do nothing for
                            // clicks on interactive content inside the label) walks up from the click
                            // target looking for the label. By the time that walk runs, the row just
                            // picked has closed the menu and React has unmounted it, so the walk starts
                            // on a detached node, never reaches the label, and the forward happens
                            // anyway - toggling a menu the trigger believes is closed back open.
                            //
                            // Cancelling the event skips activation behavior outright, so no ancestor
                            // can turn a pick into a re-open. A `<button>` outside a form has no other
                            // default action to lose. The `InspectOnlyButton` arm above needs none of
                            // this: it renders a `<span>`, and a select whose rows are spans has a span
                            // trigger too, so there is no labelable control to forward to.
                            onClick={event => {
                                event.preventDefault();
                                handleOptionClick(option);
                            }}
                            disabled={option.disabled}
                            role="option"
                            aria-selected={isSelected}
                            data-select-option=""
                        >
                            {optionBody}
                        </button>
                    );
                })}
            </div>
        </div>
    ) : null;

    const triggerClass = selectTriggerClass({ variant, size, open: isOpen });
    const triggerBody = (
        <SelectTriggerBody
            label={triggerHasValue ? selectedSummary : undefined}
            secondaryLabel={!multiple ? selectedOption?.secondaryLabel : undefined}
            icon={triggerIconOption?.icon}
            placeholder={resolvedPlaceholder}
            open={isOpen}
        />
    );

    // A closed select opens on the arrows as well as on Enter and Space, the way a native one does.
    const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (isOpen || disabled || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
        if (dropdownRef.current?.contains(event.target as Node)) return;
        event.preventDefault();
        setIsOpen(true);
    };

    return (
        <div
            ref={selectRef}
            className={cn("relative", fullWidth && "w-full min-w-0", className)}
            onKeyDown={handleTriggerKeyDown}
        >
            {spanTrigger ? (
                // `Button`'s own classes, spelled out: `Button` renders a `<button>`, and the whole
                // point of the span trigger is to not be one. Kept in the order it applies them so
                // the two triggers are indistinguishable; the dimming is computed rather than left
                // to `disabled:`, which a span never matches.
                <InspectOnlyButton
                    id={id}
                    disabled={disabled}
                    aria-expanded={isOpen}
                    aria-label={ariaLabel}
                    className={cn(
                        "inline-flex items-center justify-center gap-2 rounded-md font-medium",
                        "transition-all duration-150 ease-out focus:outline-none cursor-default",
                        disabled && "opacity-50",
                        "text-fg-muted hover:bg-fill hover:text-fg",
                        fullWidth && "w-full",
                        triggerClass,
                    )}
                    onClick={() => !disabled && setIsOpen(!isOpen)}
                >
                    {triggerBody}
                </InspectOnlyButton>
            ) : (
                <Button
                    id={id}
                    variant="ghost"
                    size={size}
                    fullWidth={fullWidth}
                    disabled={disabled}
                    aria-label={ariaLabel}
                    aria-expanded={isOpen}
                    className={triggerClass}
                    onClick={() => !disabled && setIsOpen(!isOpen)}
                >
                    {triggerBody}
                </Button>
            )}

            {dropdownPanel &&
                (portalMenu ? createPortal(dropdownPanel, portalTarget ?? hostWindow.document.body) : dropdownPanel)}
        </div>
    );
}

/**
 * Combobox component with search functionality
 */
export function Combobox({
    id,
    options,
    value,
    onChange,
    placeholder,
    disabled = false,
    size = "md",
    variant = "default",
    fullWidth = false,
    className = "",
    filterOptions = true,
    portalMenu = false,
    portalMenuMaxWidth,
    defaultOpen = false,
    onOpenChange,
}: SelectProps & {
    filterOptions?: boolean;
}) {
    const hostWindow = useHostWindow();
    const portalTarget = useFloatingPortalTarget();
    const { t } = useTranslation();
    const resolvedPlaceholder = placeholder ?? t("dialogs.select.searchPlaceholder");
    const optionLabel = (o: SelectOption) => (o.labelKey ? t(o.labelKey) : o.label ?? "");
    const [isOpen, setIsOpen] = useState(defaultOpen);
    useOpenChange(isOpen, onOpenChange);
    const [searchTerm, setSearchTerm] = useState("");
    const [filteredOptions, setFilteredOptions] = useState(options);
    const selectRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const dropdownRef = useRef<HTMLDivElement | null>(null);
    // The list hangs off the input the author is typing in, so focus stays there; Escape and focus
    // moving on still close it.
    useFloatingLayer({
        open: isOpen,
        onClose: () => setIsOpen(false),
        panelRef: dropdownRef,
        ownerRefs: [selectRef],
        initialFocus: false,
        itemSelector: SELECT_OPTION_SELECTOR,
        // Out of the panel it belongs to, the list no longer moves when the panel scrolls.
        closeOnOutsideWheel: portalMenu,
    });
    const [dropdownDirection, setDropdownDirection] = useState<"down" | "up">("down");

    useEffect(() => {
        if (filterOptions) {
            setFilteredOptions(
                options.filter(option =>
                    optionLabel(option).toLowerCase().includes(searchTerm.toLowerCase())
                )
            );
        } else {
            setFilteredOptions(options);
        }
    }, [options, searchTerm, filterOptions]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as Node;
            // A portaled list is outside the field's own subtree.
            if (selectRef.current && !selectRef.current.contains(target) && !dropdownRef.current?.contains(target)) {
                setIsOpen(false);
            }
        };

        hostWindow.document.addEventListener("mousedown", handleClickOutside, true);
        return () => hostWindow.document.removeEventListener("mousedown", handleClickOutside, true);
    }, []);

    useEffect(() => {
        if (isOpen && inputRef.current) {
            inputRef.current.focus();
        }
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) {
            setDropdownDirection("down");
        }
    }, [isOpen]);

    useLayoutEffect(() => {
        if (!isOpen || portalMenu) return;

        const updateDirection = () => {
            if (!selectRef.current || !dropdownRef.current) return;
            const triggerRect = selectRef.current.getBoundingClientRect();
            const dropdownRect = dropdownRef.current.getBoundingClientRect();
            const spaceBelow = hostWindow.innerHeight - triggerRect.bottom;
            const spaceAbove = triggerRect.top;
            const shouldOpenUp =
                dropdownRect.height > spaceBelow && spaceAbove >= dropdownRect.height;
            setDropdownDirection(shouldOpenUp ? "up" : "down");
        };

        updateDirection();
        hostWindow.addEventListener("resize", updateDirection);
        hostWindow.addEventListener("scroll", updateDirection, true);
        return () => {
            hostWindow.removeEventListener("resize", updateDirection);
            hostWindow.removeEventListener("scroll", updateDirection, true);
        };
    }, [isOpen, portalMenu, filteredOptions.length, searchTerm, value]);
    const portalMenuStyle = usePortalMenuStyle({
        open: isOpen && portalMenu,
        triggerRef: selectRef,
        menuRef: dropdownRef,
        placement: "auto",
        maxWidth: portalMenuMaxWidth,
        contents: `${filteredOptions.length} ${searchTerm}`,
    });

    const selectedOption = options.find(option => option.value === value);
    const displayValue = selectedOption ? optionLabel(selectedOption) : "";

    const handleOptionClick = (option: SelectOption) => {
        if (option.disabled) return;
        onChange?.(option.value);
        setIsOpen(false);
        setSearchTerm("");
    };

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setSearchTerm(e.target.value);
        if (!isOpen) setIsOpen(true);
    };

    const dropdownPanel = isOpen ? (
        <div
            ref={dropdownRef}
            className={cn(
                "bg-surface-raised border border-edge-strong rounded-md shadow-lg",
                filteredOptions.length > 0 ? "overflow-y-auto" : "p-3",
                !portalMenu && "absolute z-50 w-full left-0",
                !portalMenu && filteredOptions.length > 0 && "max-h-60",
                !portalMenu && (dropdownDirection === "down" ? "top-full mt-1" : "bottom-full mb-1"),
            )}
            style={portalMenu ? portalMenuStyle : undefined}
        >
            {filteredOptions.length > 0
                ? filteredOptions.map((option) => (
                    <button
                        key={option.value}
                        data-select-option=""
                        className={cn(
                            "w-full flex items-center gap-2 px-3 py-2 text-left text-sm",
                            "transition-colors duration-150",
                            option.disabled
                                ? "text-fg-subtle cursor-not-allowed"
                                : "text-fg hover:bg-fill cursor-default",
                            option.value === value && "bg-fill text-fg",
                        )}
                        onClick={() => handleOptionClick(option)}
                        disabled={option.disabled}
                    >
                        {option.icon && (
                            <div className="flex-shrink-0 text-fg-muted">
                                {option.icon}
                            </div>
                        )}
                        <span className="truncate">{optionLabel(option)}</span>
                    </button>
                ))
                : <p className="text-sm text-fg-muted">{t("common.noMatchesFound")}</p>}
        </div>
    ) : null;

    return (
        <div ref={selectRef} className={cn("relative", fullWidth && "w-full min-w-0", className)}>
            <div className={comboboxBoxClass({ variant, size, open: isOpen })}>
                <input
                    id={id}
                    ref={inputRef}
                    type="text"
                    value={isOpen ? searchTerm : displayValue}
                    onChange={handleInputChange}
                    onFocus={() => !disabled && setIsOpen(true)}
                    placeholder={resolvedPlaceholder}
                    disabled={disabled}
                    className={comboboxInputClass(Boolean(displayValue))}
                />
                <ComboboxChevron open={isOpen} />
            </div>

            {dropdownPanel &&
                (portalMenu ? createPortal(dropdownPanel, portalTarget ?? hostWindow.document.body) : dropdownPanel)}
        </div>
    );
}

export { SelectGroup } from "./SelectTrigger";
