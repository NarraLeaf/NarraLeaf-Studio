import { useEffect, useState } from "react";
import { useTranslation } from "@/lib/i18n";
import type { MixedValue } from "@/lib/components/elements/mixedValue";
import type { ContextMenuDef } from "@/lib/components/elements/ContextMenu";
import { IconButtonSegGroup } from "@/apps/workspace/modules/properties/framework/fields/IconButtonSegGroup";
import { ColorPickerTrigger } from "@/apps/workspace/modules/properties/framework/fields/ColorPickerField";
import { parseColorValue } from "@/apps/workspace/modules/properties/framework/utils/colorUtils";
import type { ColorValue } from "@/apps/workspace/modules/properties/framework/types";
import { NumericDraftEnhancedInput } from "@/lib/components/inputs/NumericDraftEnhancedInput";
import { Select } from "@/lib/components/elements/Select";
import { InspectOnlyButton } from "@/lib/components/elements/InspectOnlyButton";
import type { AppearanceFieldTransition, AppearancePropertyKey, AppearanceVariant } from "@shared/types/ui-editor/appearance";
import { ChevronsDownUp, Droplets, Square } from "lucide-react";
import { BORDER_STYLE_OPTIONS, STROKE_SIDE_OPTIONS, controlButtonClass } from "@/lib/ui-editor/widget-modules/shared/chrome/constants";
import { InlineMenuTriggerButton } from "@/lib/ui-editor/widget-modules/shared/chrome/InlineMenuTriggerButton";
import {
    strokeSideSelectedIds,
    strokeSideSpecFromSelectedIds,
} from "@/lib/ui-editor/widget-modules/shared/chrome/strokeSideSpec";
import { formatPercentDisplay, readFiniteNumber } from "./appearanceCompactHelpers";
import { AppearanceFieldMotionButton } from "./AppearanceMotionControls";
import { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";

const BORDER_STYLE_SELECT_OPTIONS = BORDER_STYLE_OPTIONS.map(o => ({
    value: o.value,
    labelKey: o.labelKey,
}));

function coerceBorderStyleSelectValue(raw: string): string {
    const v = String(raw ?? "none").toLowerCase();
    return v === "solid" || v === "dashed" || v === "dotted" || v === "none" ? v : "none";
}

export type BorderStrokeCompactRowsProps = {
    /** Persisted expand state is keyed by element id (editing-area cache). */
    elementId: string;
    draftResetKey: string;
    variant: AppearanceVariant;
    setFieldTransition: (groupKey: AppearancePropertyKey, transition: AppearanceFieldTransition | null) => void;
    motionVisible: boolean;
    borderStyleValue: string;
    onBorderStyleChange: (next: string) => void;
    borderWidth: number;
    onBorderWidthChange: (width: number) => void;
    strokeSideRaw: string;
    onStrokeSideChange: (next: string) => void;
    borderColorCss: string;
    onBorderColorChange: (next: ColorValue) => void;
    strokeOpacity01: number;
    onStrokeOpacity01Change: (opacity01: number) => void;
    moreMenu: ContextMenuDef;
    moreMenuAriaLabel: string;
    /** What the selected elements hold differently, by property. */
    mixed?: (key: "borderStyle" | "borderWidth" | "strokeSide" | "borderColor" | "strokeOpacity") => MixedValue | null;
};

export function BorderStrokeCompactRows({
    elementId,
    draftResetKey,
    variant,
    setFieldTransition,
    motionVisible,
    borderStyleValue,
    onBorderStyleChange,
    borderWidth,
    onBorderWidthChange,
    strokeSideRaw,
    onStrokeSideChange,
    borderColorCss,
    onBorderColorChange,
    strokeOpacity01,
    onStrokeOpacity01Change,
    moreMenu,
    moreMenuAriaLabel,
    mixed,
}: BorderStrokeCompactRowsProps) {
    const { t } = useTranslation();
    const [sidesExpanded, setSidesExpanded] = useState(false);

    useEffect(() => {
        setSidesExpanded(UIEditorStateService.getInstance().getAppearanceBorderSidesExpanded(elementId));
    }, [elementId]);

    const toggleSidesExpanded = () => {
        const svc = UIEditorStateService.getInstance();
        const next = !svc.getAppearanceBorderSidesExpanded(elementId);
        svc.setAppearanceBorderSidesExpanded(elementId, next);
        setSidesExpanded(next);
    };

    const styleSelectValue = coerceBorderStyleSelectValue(borderStyleValue);
    const sideStr = String(strokeSideRaw ?? "all");

    return (
        <>
            <div className="flex gap-2 flex-nowrap items-stretch min-w-0">
                {/* Never narrower than its longest style name: the width beside it folds into a button. */}
                <div className="flex-1 min-w-[5.5rem]">
                    <Select
                        mixed={mixed?.("borderStyle") ?? null}
                        value={styleSelectValue}
                        options={BORDER_STYLE_SELECT_OPTIONS}
                        fullWidth
                        onChange={next => onBorderStyleChange(String(next))}
                    />
                </div>
                <div className="min-w-0 basis-28 shrink grow-0">
                    <div className="flex items-center gap-1 min-w-0">
                        <NumericDraftEnhancedInput
                            mixed={mixed?.("borderWidth") ?? null}
                            committedDisplay={String(Math.max(0, borderWidth))}
                            draftResetKey={`${draftResetKey}-bw`}
                            onFiniteNumber={width => {
                                if (width < 0) return;
                                onBorderWidthChange(width);
                            }}
                            inputMode="numeric"
                            type="number"
                            min={0}
                            unit="px"
                            leftIcon={<Square className="w-4 h-4 text-fg-muted" />}
                            className="w-full min-w-0"
                        />
                        {motionVisible ? (
                            <AppearanceFieldMotionButton
                                variant={variant}
                                setFieldTransition={setFieldTransition}
                                groupKey="borderWidth"
                                draftResetKey={draftResetKey}
                            />
                        ) : null}
                    </div>
                </div>
                {/* Expanding the per-side row only reveals which edges the stroke is drawn on; the
                    revealed segments write, this chevron does not. An {@link InspectOnlyButton} for
                    the same reason as `CollapsibleMiniSection`: as a `<button>` the `<fieldset
                    disabled>` a frozen workspace puts around an inspector field caught it, and the
                    author could not find out that a stroke was, say, top-only. */}
                <InspectOnlyButton
                    data-tip={t("widgetAppearance.border.sidesTitle")}
                    aria-label={t("widgetAppearance.border.sidesExpandAria")}
                    aria-expanded={sidesExpanded}
                    onClick={toggleSidesExpanded}
                    className={`${controlButtonClass(sidesExpanded)} cursor-default`}
                >
                    <ChevronsDownUp className="w-4 h-4" />
                </InspectOnlyButton>
            </div>

            {sidesExpanded ? (
                <div className="mt-1 min-w-0">
                    <IconButtonSegGroup
                        options={STROKE_SIDE_OPTIONS}
                        mode="multipleExclusivePrimary"
                        exclusivePrimaryId="all"
                        mixed={mixed?.("strokeSide") ?? null}
                        value={strokeSideSelectedIds(sideStr)}
                        onChange={next => {
                            if (Array.isArray(next)) {
                                onStrokeSideChange(strokeSideSpecFromSelectedIds(next));
                            }
                        }}
                        showLabels={false}
                        density="compact"
                    />
                </div>
            ) : null}

            <div className="flex gap-2 flex-nowrap items-center min-w-0 pt-1">
                <div className="flex items-center gap-1 shrink-0">
                    <ColorPickerTrigger
                        mixed={mixed?.("borderColor") ?? null}
                        value={parseColorValue(String(borderColorCss ?? ""), {
                            hex: "#000000",
                            alpha: 1,
                        })}
                        displayMode="icon"
                        brandPalette
                        allowOpacity={false}
                        onChange={onBorderColorChange}
                    />
                    {motionVisible ? (
                        <AppearanceFieldMotionButton
                            variant={variant}
                            setFieldTransition={setFieldTransition}
                            groupKey="borderColor"
                            draftResetKey={draftResetKey}
                        />
                    ) : null}
                </div>
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                        <NumericDraftEnhancedInput
                            mixed={mixed?.("strokeOpacity") ?? null}
                            committedDisplay={formatPercentDisplay(readFiniteNumber(strokeOpacity01, 1))}
                            draftResetKey={`${draftResetKey}-so`}
                            onFiniteNumber={value => {
                                const clamped = Math.min(100, Math.max(0, value));
                                onStrokeOpacity01Change(clamped / 100);
                            }}
                            inputMode="decimal"
                            unit="%"
                            min={0}
                            max={100}
                            precision={null}
                            leftIcon={<Droplets className="w-4 h-4 text-fg-muted" />}
                            className="w-full min-w-0"
                        />
                        {motionVisible ? (
                            <AppearanceFieldMotionButton
                                variant={variant}
                                setFieldTransition={setFieldTransition}
                                groupKey="strokeOpacity"
                                draftResetKey={draftResetKey}
                            />
                        ) : null}
                    </div>
                </div>
                <InlineMenuTriggerButton menu={moreMenu} ariaLabel={moreMenuAriaLabel} className="z-10 shrink-0" />
            </div>
        </>
    );
}
