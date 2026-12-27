import { useCallback, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { ContextMenu } from "@/lib/components/elements/ContextMenu";
import { NumericDraftEnhancedInput } from "@/lib/components/inputs/NumericDraftEnhancedInput";
import { useTranslation } from "@/lib/i18n";
import type { UILayoutSizing } from "@shared/types/ui-editor/document";
import { cn } from "@/lib/utils/cn";

export type LayoutSizingControlProps = {
    /** Axis glyph shown at the start of the field (`W`, `H`, or an icon). */
    axisIcon: ReactNode;
    committedDisplay: string;
    placeholder?: string;
    draftResetKey: string;
    ariaLabel: string;
    sizing: UILayoutSizing | "mixed";
    sizingOptions: readonly UILayoutSizing[];
    sizingLabels: Record<UILayoutSizing, string>;
    onSizingChange: (sizing: UILayoutSizing) => void;
    onValueCommit: (value: number) => void;
    disabled?: boolean;
    readOnly?: boolean;
};

/**
 * Figma-like width/height field: the value stays editable and the chevron chooses what drives the
 * axis. Typing a number commits a fixed size; choosing Hug/Fill keeps the stored pixel value only as
 * the fallback used when that mode stops being valid for the element's parent.
 */
export function LayoutSizingControl({
    axisIcon,
    committedDisplay,
    placeholder,
    draftResetKey,
    ariaLabel,
    sizing,
    sizingOptions,
    sizingLabels,
    onSizingChange,
    onValueCommit,
    disabled = false,
    readOnly = false,
}: LayoutSizingControlProps) {
    const { t } = useTranslation();
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const [menu, setMenu] = useState<{
        left: number;
        top: number;
        anchor: { left: number; right: number; top: number; bottom: number; width: number; height: number };
    } | null>(null);

    const openMenu = useCallback(() => {
        const trigger = triggerRef.current;
        if (!trigger || disabled || readOnly || sizingOptions.length <= 1) {
            return;
        }
        const rect = trigger.getBoundingClientRect();
        setMenu({
            left: Math.max(8, rect.right - 192),
            top: rect.bottom + 4,
            anchor: {
                left: rect.left,
                right: rect.right,
                top: rect.top,
                bottom: rect.bottom,
                width: rect.width,
                height: rect.height,
            },
        });
    }, [disabled, readOnly, sizingOptions.length]);

    const modeLabel = sizing === "mixed" ? t("properties.layout.mixed") : sizingLabels[sizing];
    const canChooseSizing = sizingOptions.length > 1 && !disabled && !readOnly;

    return (
        <>
            <div
                className={cn(
                    "flex min-w-0 w-full items-stretch overflow-hidden rounded-md border border-edge bg-surface-raised",
                    "focus-within:border-primary/70 focus-within:ring-1 focus-within:ring-primary/30",
                    (disabled || readOnly) && "opacity-70",
                )}
            >
                <NumericDraftEnhancedInput
                    committedDisplay={committedDisplay}
                    placeholder={placeholder}
                    draftResetKey={draftResetKey}
                    onFiniteNumber={onValueCommit}
                    inputMode="numeric"
                    type="number"
                    precision={2}
                    leftIcon={axisIcon}
                    className="min-w-0 flex-1 rounded-none border-0 bg-transparent shadow-none focus-within:ring-0"
                    selectAllOnFocus
                    popoverWhenNarrow={false}
                    aria-label={ariaLabel}
                    disabled={disabled}
                    readOnly={readOnly}
                />
                <button
                    ref={triggerRef}
                    type="button"
                    onClick={openMenu}
                    aria-label={`${ariaLabel}: ${t("properties.layout.sizingMode")} (${modeLabel})`}
                    aria-haspopup="menu"
                    aria-expanded={menu !== null}
                    data-tip={`${t("properties.layout.sizingMode")}: ${modeLabel}`}
                    disabled={!canChooseSizing}
                    className={cn(
                        "grid w-6 shrink-0 cursor-default place-items-center border-l border-edge bg-transparent text-fg-muted transition",
                        canChooseSizing ? "hover:bg-fill hover:text-fg" : "cursor-not-allowed opacity-55",
                    )}
                >
                    <ChevronDown className="h-3.5 w-3.5" />
                </button>
            </div>
            {menu ? (
                <ContextMenu
                    visible
                    iconsEnabled
                    position={{ x: menu.left, y: menu.top }}
                    anchorRect={menu.anchor}
                    onClose={() => setMenu(null)}
                    items={sizingOptions.map(option => ({
                        id: `sizing-${option}`,
                        label: sizingLabels[option],
                        icon: sizing === option ? <Check className="h-3.5 w-3.5 text-primary" /> : undefined,
                        onClick: () => {
                            onSizingChange(option);
                            setMenu(null);
                        },
                    }))}
                />
            ) : null}
        </>
    );
}
