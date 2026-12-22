import { useEffect } from "react";
import {
    Baseline,
    Droplets,
    Italic,
    Move,
    Type,
} from "lucide-react";
import type {
    AppearanceFieldTransition,
    AppearancePropertyKey,
    AppearanceRowValue,
    AppearanceVariant,
    TextAppearancePropertyKey,
} from "@shared/types/ui-editor/appearance";
import { getSupportedEffectKindsForWidgetType } from "@shared/types/ui-editor/effects";
import { useTranslation } from "@/lib/i18n";
import { useReadMixedRows } from "../appearanceSelection";
import type { FontAssetFieldDefinition } from "@/apps/workspace/modules/properties/framework/types";
import type { ColorValue } from "@/apps/workspace/modules/properties/framework/types";
import { ColorPickerTrigger } from "@/apps/workspace/modules/properties/framework/fields/ColorPickerField";
import { FontAssetField } from "@/apps/workspace/modules/properties/framework/fields/FontAssetField";
import { parseColorValue, serializeColorValue } from "@/apps/workspace/modules/properties/framework/utils/colorUtils";
import { Select } from "@/lib/components/elements/Select";
import { NumericDraftEnhancedInput } from "@/lib/components/inputs/NumericDraftEnhancedInput";
import type { UIInspectorData } from "@/lib/ui-editor/widget-modules/types";
import type { TextWidgetProps } from "@/lib/ui-editor/widget-modules/builtin/text/types";
import {
    getRowValueForModuleEdit,
    moduleHasExclusiveState,
    type ModuleEditMode,
    TEXT_MODULE_KEYS,
    type TextAppearanceModuleId,
    updateRowValueForModuleEditOrEnsure,
} from "./appearanceModuleState";
import { formatPercentDisplay, readFiniteNumber } from "./appearanceCompactHelpers";
import { CompactModuleCard } from "./CompactModuleCard";
import { CompactModuleStateHeader } from "./CompactModuleStateHeader";
import { AppearanceFieldMotionButton, ModuleMotionMenuButton } from "./AppearanceMotionControls";
import { CompactEffectsAppearance } from "./CompactEffectsAppearance";
import { useAppearancePositionInLayout } from "../appearancePositionOwner";

type Props = {
    variant: AppearanceVariant;
    commitVariant: (v: AppearanceVariant) => void;
    setFieldTransition: (groupKey: AppearancePropertyKey, transition: AppearanceFieldTransition | null) => void;
    draftResetKey: string;
    inspectorData: UIInspectorData;
    onSaving: (saving: boolean) => void;
    textModuleModes: Record<TextAppearanceModuleId, ModuleEditMode>;
    setTextModuleMode: (module: TextAppearanceModuleId, mode: ModuleEditMode) => void;
    textMotionVisibility: Record<TextAppearanceModuleId, boolean>;
    setTextMotionVisible: (module: TextAppearanceModuleId, visible: boolean) => void;
    motionFieldsConfigured: Record<TextAppearanceModuleId, boolean>;
};

function readString(value: unknown, fallback: string): string {
    return typeof value === "string" ? value : fallback;
}

function segButtonClass(active: boolean): string {
    return [
        "grid h-9 w-9 place-items-center rounded-md border transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
        active
            ? "border-primary/50 bg-primary/20 text-fg"
            : "border-edge bg-surface-raised text-fg-muted hover:bg-fill hover:text-fg",
    ].join(" ");
}

export function CompactTextAppearance({
    variant,
    commitVariant,
    setFieldTransition,
    draftResetKey,
    inspectorData,
    onSaving,
    textModuleModes,
    setTextModuleMode,
    textMotionVisibility,
    setTextMotionVisible,
    motionFieldsConfigured,
}: Props) {
    const { t } = useTranslation();
    const mixed = useReadMixedRows();
    const positionInLayout = useAppearancePositionInLayout();
    const typographyMode = textModuleModes.typography;
    const transformMode = textModuleModes.transform;
    const effectsMode = textModuleModes.effects;
    const typographyMotionVisible = textMotionVisibility.typography;
    const transformMotionVisible = textMotionVisibility.transform;
    const effectsMotionVisible = textMotionVisibility.effects;

    useEffect(() => {
        (["typography", "transform", "effects"] as const).forEach(mid => {
            const m = textModuleModes[mid];
            if (m !== "default" && !moduleHasExclusiveState(variant, TEXT_MODULE_KEYS[mid], m)) {
                setTextModuleMode(mid, "default");
            }
        });
    }, [variant, textModuleModes, setTextModuleMode]);

    const getTypography = (key: TextAppearancePropertyKey) =>
        getRowValueForModuleEdit(variant, key, typographyMode);
    const getTransform = (key: TextAppearancePropertyKey) =>
        getRowValueForModuleEdit(variant, key, transformMode);

    const patch = (
        moduleKeys: readonly TextAppearancePropertyKey[],
        key: TextAppearancePropertyKey,
        mode: ModuleEditMode,
        value: AppearanceRowValue
    ) => {
        commitVariant(updateRowValueForModuleEditOrEnsure(variant, moduleKeys, key, mode, value));
    };

    const patchTypography = (key: TextAppearancePropertyKey, value: AppearanceRowValue) =>
        patch(TEXT_MODULE_KEYS.typography, key, typographyMode, value);
    const patchTransform = (key: TextAppearancePropertyKey, value: AppearanceRowValue) =>
        patch(TEXT_MODULE_KEYS.transform, key, transformMode, value);

    const fontField: FontAssetFieldDefinition<UIInspectorData> = {
        id: "compact.text.fontAssetId",
        type: "fontAsset",
        label: t("widgetAppearance.typography.font"),
        getValue: () => {
            const value = getTypography("fontAssetId");
            return typeof value === "string" ? value : null;
        },
        setValue: (_data, value) => patchTypography("fontAssetId", value ?? null),
    };

    const fontStyle = readString(getTypography("fontStyle"), "normal") as TextWidgetProps["fontStyle"];
    // Differing across the selection it is not pressed, and pressing it makes them all italic.
    const mixedStyle = mixed("fontStyle", typographyMode);
    const italic = !mixedStyle && fontStyle === "italic";
    const fontWeight = readString(getTypography("fontWeight"), "normal") as TextWidgetProps["fontWeight"];
    const colorRaw = readString(getTypography("color"), "#e5e7eb");
    const colorValue = parseColorValue(colorRaw, { hex: "#e5e7eb", alpha: 1 });

    return (
        <div className="space-y-3 min-w-0">
            <CompactModuleCard
                title={t("widgetAppearance.typography.title")}
                headerHoverAction={
                    <ModuleMotionMenuButton
                        enabled={typographyMotionVisible}
                        hasConfiguredFields={motionFieldsConfigured.typography}
                        onEnabledChange={visible => setTextMotionVisible("typography", visible)}
                    />
                }
                headerRight={
                    <CompactModuleStateHeader
                        variant={variant}
                        commitVariant={commitVariant}
                        moduleKeys={TEXT_MODULE_KEYS.typography}
                        mode={typographyMode}
                        onModeChange={m => setTextModuleMode("typography", m)}
                    />
                }
            >
                <FontAssetField mixed={mixed("fontAssetId", typographyMode)} field={fontField} data={inspectorData} onSaving={onSaving} />

                <div className="flex flex-wrap gap-2 min-w-0">
                    <div className="flex-1 min-w-[6rem]">
                        <div className="flex items-center gap-1 min-w-0">
                            <NumericDraftEnhancedInput
                                mixed={mixed("fontSize", typographyMode)}
                                committedDisplay={String(readFiniteNumber(getTypography("fontSize"), 16))}
                                draftResetKey={`${draftResetKey}-fontSize`}
                                onFiniteNumber={v => patchTypography("fontSize", Math.min(256, Math.max(8, v)))}
                                inputMode="numeric"
                                type="number"
                                min={8}
                                max={256}
                                unit="px"
                                leftIcon={<Type className="w-4 h-4 text-fg-muted" />}
                                className="w-full min-w-0"
                                selectAllOnFocus
                            />
                            {typographyMotionVisible ? (
                                <AppearanceFieldMotionButton
                                    variant={variant}
                                    setFieldTransition={setFieldTransition}
                                    groupKey="fontSize"
                                    draftResetKey={draftResetKey}
                                />
                            ) : null}
                        </div>
                    </div>
                    <div className="flex-1 min-w-[6rem]">
                        <div className="flex items-center gap-1 min-w-0">
                            <NumericDraftEnhancedInput
                                mixed={mixed("lineHeight", typographyMode)}
                                committedDisplay={String(readFiniteNumber(getTypography("lineHeight"), 1.4))}
                                draftResetKey={`${draftResetKey}-lineHeight`}
                                onFiniteNumber={v => {
                                    if (v <= 0) return;
                                    patchTypography("lineHeight", Math.min(4, Math.max(0.8, v)));
                                }}
                                inputMode="decimal"
                                type="number"
                                min={0.8}
                                max={4}
                                step={0.05}
                                leftIcon={<Baseline className="w-4 h-4 text-fg-muted" />}
                                className="w-full min-w-0"
                                selectAllOnFocus
                            />
                            {typographyMotionVisible ? (
                                <AppearanceFieldMotionButton
                                    variant={variant}
                                    setFieldTransition={setFieldTransition}
                                    groupKey="lineHeight"
                                    draftResetKey={draftResetKey}
                                />
                            ) : null}
                        </div>
                    </div>
                    <button
                        type="button"
                        className={segButtonClass(italic)}
                        aria-label={
                            italic
                                ? t("widgetAppearance.typography.disableItalic")
                                : t("widgetAppearance.typography.enableItalic")
                        }
                        aria-pressed={mixedStyle ? "mixed" : italic}
                        data-tip={t("widgetAppearance.typography.italic")}
                        onClick={() => {
                            mixedStyle?.touch();
                            patchTypography("fontStyle", italic ? "normal" : "italic");
                        }}
                    >
                        <Italic className="h-4 w-4" />
                    </button>
                </div>

                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-end min-w-0">
                    <div className="min-w-0">
                        <span className="mb-1 block text-2xs text-fg-muted">{t("widgetAppearance.typography.weight")}</span>
                        <Select
                            mixed={mixed("fontWeight", typographyMode)}
                            value={fontWeight}
                            options={[
                                { value: "normal", label: t("widgetAppearance.typography.weightRegular") },
                                { value: "600", label: t("widgetAppearance.typography.weightSemibold") },
                                { value: "bold", label: t("widgetAppearance.typography.weightBold") },
                            ]}
                            fullWidth
                            onChange={next => patchTypography("fontWeight", String(next))}
                        />
                    </div>
                    <div className="flex items-center gap-1">
                        <ColorPickerTrigger
                            mixed={mixed("color", typographyMode)}
                            value={colorValue}
                            displayMode="icon"
                            brandPalette
                            allowOpacity={false}
                            onChange={(next: ColorValue) => patchTypography("color", serializeColorValue(next))}
                        />
                        {typographyMotionVisible ? (
                            <AppearanceFieldMotionButton
                                variant={variant}
                                setFieldTransition={setFieldTransition}
                                groupKey="color"
                                draftResetKey={draftResetKey}
                            />
                        ) : null}
                    </div>
                </div>
            </CompactModuleCard>

            <CompactModuleCard
                title={t("widgetAppearance.transform.title")}
                headerHoverAction={
                    <ModuleMotionMenuButton
                        enabled={transformMotionVisible}
                        hasConfiguredFields={motionFieldsConfigured.transform}
                        onEnabledChange={visible => setTextMotionVisible("transform", visible)}
                    />
                }
                headerRight={
                    <CompactModuleStateHeader
                        variant={variant}
                        commitVariant={commitVariant}
                        moduleKeys={TEXT_MODULE_KEYS.transform}
                        mode={transformMode}
                        onModeChange={m => setTextModuleMode("transform", m)}
                    />
                }
            >
                {positionInLayout ? null : (
                    <div className="flex flex-wrap gap-2 min-w-0">
                        <div className="flex min-w-[6rem] flex-1 flex-col gap-1">
                            <span className="text-2xs text-fg-muted">{t("widgetAppearance.transform.xOffset")}</span>
                            <div className="flex items-center gap-1 min-w-0">
                                <NumericDraftEnhancedInput
                                    mixed={mixed("transformOffsetX", transformMode)}
                                    committedDisplay={String(readFiniteNumber(getTransform("transformOffsetX"), 0))}
                                    draftResetKey={`${draftResetKey}-tox`}
                                    onFiniteNumber={v => patchTransform("transformOffsetX", v)}
                                    inputMode="numeric"
                                    type="number"
                                    unit="px"
                                    leftIcon={<Move className="w-4 h-4 text-fg-muted" />}
                                    className="w-full min-w-0"
                                    selectAllOnFocus
                                />
                                {transformMotionVisible ? (
                                    <AppearanceFieldMotionButton
                                        variant={variant}
                                        setFieldTransition={setFieldTransition}
                                        groupKey="transformOffsetX"
                                        draftResetKey={draftResetKey}
                                    />
                                ) : null}
                            </div>
                        </div>
                        <div className="flex min-w-[6rem] flex-1 flex-col gap-1">
                            <span className="text-2xs text-fg-muted">{t("widgetAppearance.transform.yOffset")}</span>
                            <div className="flex items-center gap-1 min-w-0">
                                <NumericDraftEnhancedInput
                                    mixed={mixed("transformOffsetY", transformMode)}
                                    committedDisplay={String(readFiniteNumber(getTransform("transformOffsetY"), 0))}
                                    draftResetKey={`${draftResetKey}-toy`}
                                    onFiniteNumber={v => patchTransform("transformOffsetY", v)}
                                    inputMode="numeric"
                                    type="number"
                                    unit="px"
                                    leftIcon={<Move className="w-4 h-4 text-fg-muted" />}
                                    className="w-full min-w-0"
                                    selectAllOnFocus
                                />
                                {transformMotionVisible ? (
                                    <AppearanceFieldMotionButton
                                        variant={variant}
                                        setFieldTransition={setFieldTransition}
                                        groupKey="transformOffsetY"
                                        draftResetKey={draftResetKey}
                                    />
                                ) : null}
                            </div>
                        </div>
                    </div>
                )}

                <div className="mt-2 flex min-w-0 flex-col gap-1">
                    <span className="text-2xs text-fg-muted">{t("widgetAppearance.transform.zoom")}</span>
                    <div className="flex items-center gap-1 min-w-0">
                        <NumericDraftEnhancedInput
                            mixed={mixed("transformScale", transformMode)}
                            committedDisplay={formatPercentDisplay(readFiniteNumber(getTransform("transformScale"), 1))}
                            draftResetKey={`${draftResetKey}-ts`}
                            onFiniteNumber={value => {
                                const clamped = Math.min(500, Math.max(1, value));
                                patchTransform("transformScale", clamped / 100);
                            }}
                            inputMode="decimal"
                            unit="%"
                            min={1}
                            max={500}
                            precision={null}
                            className="w-full min-w-0 flex-1"
                            selectAllOnFocus
                        />
                        {transformMotionVisible ? (
                            <AppearanceFieldMotionButton
                                variant={variant}
                                setFieldTransition={setFieldTransition}
                                groupKey="transformScale"
                                draftResetKey={draftResetKey}
                            />
                        ) : null}
                    </div>
                </div>

                <div className="mt-2 flex min-w-0 flex-col gap-1">
                    <span className="text-2xs text-fg-muted">{t("widgetAppearance.transform.rotation")}</span>
                    <div className="flex items-center gap-1 min-w-0">
                        <NumericDraftEnhancedInput
                            mixed={mixed("transformRotation", transformMode)}
                            committedDisplay={String(readFiniteNumber(getTransform("transformRotation"), 0))}
                            draftResetKey={`${draftResetKey}-tr`}
                            onFiniteNumber={v => patchTransform("transformRotation", v)}
                            inputMode="numeric"
                            type="number"
                            unit="°"
                            className="w-full min-w-0 flex-1"
                            selectAllOnFocus
                        />
                        {transformMotionVisible ? (
                            <AppearanceFieldMotionButton
                                variant={variant}
                                setFieldTransition={setFieldTransition}
                                groupKey="transformRotation"
                                draftResetKey={draftResetKey}
                            />
                        ) : null}
                    </div>
                </div>

                <div className="mt-2 flex min-w-0 flex-col gap-1">
                    <span className="text-2xs text-fg-muted">{t("widgetAppearance.transform.opacity")}</span>
                    <div className="flex items-center gap-1 min-w-0">
                        <NumericDraftEnhancedInput
                            mixed={mixed("transformOpacity", transformMode)}
                            committedDisplay={formatPercentDisplay(
                                readFiniteNumber(getTransform("transformOpacity"), 1)
                            )}
                            draftResetKey={`${draftResetKey}-top`}
                            onFiniteNumber={value => {
                                const clamped = Math.min(100, Math.max(0, value));
                                patchTransform("transformOpacity", clamped / 100);
                            }}
                            inputMode="decimal"
                            unit="%"
                            min={0}
                            max={100}
                            precision={null}
                            leftIcon={<Droplets className="w-4 h-4 text-fg-muted" />}
                            className="w-full min-w-0 flex-1"
                            selectAllOnFocus
                        />
                        {transformMotionVisible ? (
                            <AppearanceFieldMotionButton
                                variant={variant}
                                setFieldTransition={setFieldTransition}
                                groupKey="transformOpacity"
                                draftResetKey={draftResetKey}
                            />
                        ) : null}
                    </div>
                </div>
            </CompactModuleCard>

            <CompactEffectsAppearance
                variant={variant}
                commitVariant={commitVariant}
                setFieldTransition={setFieldTransition}
                draftResetKey={draftResetKey}
                moduleKeys={TEXT_MODULE_KEYS.effects}
                editMode={effectsMode}
                onModeChange={m => setTextModuleMode("effects", m)}
                motionVisible={effectsMotionVisible}
                onMotionVisibleChange={visible => setTextMotionVisible("effects", visible)}
                moduleMotionFieldsConfigured={motionFieldsConfigured.effects}
                supportedKinds={getSupportedEffectKindsForWidgetType(inspectorData.element.type)}
            />
        </div>
    );
}
