import type { AppearanceModel } from "@shared/types/ui-editor/appearance";
import type { UIElement } from "@shared/types/ui-editor/document";
import { useLayoutEffect } from "react";
import { AlignCenter, AlignLeft, AlignRight, Baseline, Type } from "lucide-react";
import { isAppearanceModel, type AppearanceRowValue, type TextAppearancePropertyKey } from "@shared/types/ui-editor/appearance";
import type { UITextInputMode } from "@shared/types/ui-editor/textInput";
import type {
    ColorValue,
    CustomFieldProps,
    IconButtonSelection,
    InlineRowItemContext,
} from "@/apps/workspace/modules/properties/framework/types";
import { createPropertyEditorSchema, defineField } from "@/apps/workspace/modules/properties/framework";
import { ColorPickerTrigger } from "@/apps/workspace/modules/properties/framework/fields/ColorPickerField";
import { parseColorValue, serializeColorValue } from "@/apps/workspace/modules/properties/framework/utils/colorUtils";
import { DraftTextInput } from "@/lib/components/inputs/DraftTextInput";
import { NumericDraftEnhancedInput } from "@/lib/components/inputs/NumericDraftEnhancedInput";
import type { InspectorContext, UIInspectorData } from "@/lib/ui-editor/widget-modules/types";
import { AppearanceAuthoringPanel } from "@/lib/ui-editor/widget-modules/shared/appearance/AppearanceAuthoringPanel";
import {
    ensureButtonAppearanceHasAllKeys,
    isUsableAppearanceModel,
    patchTextAppearanceDefaultRows,
} from "@/lib/ui-editor/widget-modules/shared/appearance/initialAppearanceModel";
import { createBlueprintValueField } from "@/lib/ui-editor/widget-modules/shared/blueprint/BlueprintValueField";
import { ReadonlyBlueprintSection } from "@/lib/ui-editor/widget-modules/shared/blueprint/ReadonlyBlueprintSection";
import { createLabelSourceField } from "@/lib/ui-editor/widget-modules/shared/text/LabelSourceField";
import type { TextAlign } from "@/lib/ui-editor/widget-modules/builtin/text/types";
import { i18nStore, translate } from "@/lib/i18n";
import {
    getTextInputProps,
    patchTextInputProps,
    TEXT_INPUT_PLACEHOLDER_LABEL,
    TEXT_INPUT_SITE,
    textInputButtonBaselineProps,
    typographyPropsOf,
    withPropsTypography,
    type TextInputWidgetProps,
} from "./helpers";

const TEXT_FIELD_CLASS =
    "w-full rounded-md border border-edge bg-surface-sunken px-2 py-1.5 text-xs text-fg outline-none focus:border-primary/70 focus:ring-1 focus:ring-primary/40";

/** Always read through the live document: a schema closure can outlive the props it captured. */
function liveElement(data: UIInspectorData) {
    return data.documentService.getDocument().elements[data.element.id] ?? data.element;
}

function getLiveTextInputProps(data: UIInspectorData): TextInputWidgetProps {
    return getTextInputProps(liveElement(data));
}

function patchTextInput(data: UIInspectorData, partial: Partial<TextInputWidgetProps>): void {
    const live = liveElement(data);
    const patch = patchTextInputProps(live, partial);
    const next = getTextInputProps({ ...live, props: { ...live.props, ...patch } });
    const rows: Partial<Record<TextAppearancePropertyKey, AppearanceRowValue>> = {};
    for (const key of ["fontAssetId", "fontSize", "fontWeight", "color", "lineHeight"] as const) {
        if (key in partial) {
            rows[key] = next[key] ?? null;
        }
    }
    if (Object.keys(rows).length > 0 && isAppearanceModel(next.appearance) && isUsableAppearanceModel(next.appearance)) {
        const current = getTextInputProps(live);
        const appearance = ensureButtonAppearanceHasAllKeys(
            withPropsTypography(next.appearance, current),
            textInputButtonBaselineProps(current),
        );
        patch.appearance = patchTextAppearanceDefaultRows(appearance, rows);
    }
    data.documentService.updateElementProps(live.id, patch);
}

/** The appearance a text input is edited by: its own, with every property it can have. */
function appearanceOfTextInput(element: UIElement): AppearanceModel | null {
    const current = getTextInputProps(element);
    return isUsableAppearanceModel(current.appearance)
        ? ensureButtonAppearanceHasAllKeys(withPropsTypography(current.appearance, current), textInputButtonBaselineProps(current))
        : null;
}

/** Module-level so FieldRenderer keeps a stable component identity across schema rebuilds. */
function TextInputAppearanceField(props: CustomFieldProps<UIInspectorData>) {
    const { documentService, element } = props.data;
    const appearance = getTextInputProps(element).appearance;

    // Deferred while read-only - see `ContainerAppearanceField` for why this key-filling pass must
    // not run inside a frozen project.
    useLayoutEffect(() => {
        if (props.readOnly || !isUsableAppearanceModel(appearance)) {
            return;
        }
        const current = getTextInputProps(element);
        const next = ensureButtonAppearanceHasAllKeys(
            withPropsTypography(appearance, current),
            textInputButtonBaselineProps(current),
        );
        if (next !== appearance) {
            documentService.updateElementProps(element.id, { appearance: next }, { skipHistory: true });
        }
    }, [appearance, documentService, element, props.readOnly]);

    return (
        <AppearanceAuthoringPanel
            appearanceOf={appearanceOfTextInput}
            key={element.id}
            kind="button"
            appearance={appearance ?? null}
            onReplace={next => {
                documentService.updateElementProps(element.id, { ...typographyPropsOf(next), appearance: next });
            }}
            inspectorData={props.data}
            draftResetKey={element.id}
            readOnly={props.readOnly}
        />
    );
}

const TextInputValueBlueprintField = createBlueprintValueField({
    propPath: "value",
    valueType: "string",
    valueLabel: "value",
    title: "widgets.blueprintValue.textInputValueTitle",
    getDisplayName: ({ liveElement: live }) =>
        translate("widgets.blueprintValue.nameValue", {
            name: live.name ?? translate("widgets.defaults.textInput.name"),
        }),
    getLiteralValue: ({ liveElement: live }) => getTextInputProps(live).value,
    renderLiteralEditor: ({ data, liveElement: live }) => (
        <DraftTextInput
            className={TEXT_FIELD_CLASS}
            value={getTextInputProps(live).value}
            draftResetKey={live.id}
            // The document clamps this one to the configured maximum length, so the draft has to
            // be reconciled against what it kept.
            readCommittedValue={() => getLiveTextInputProps(data).value}
            onCommit={next => patchTextInput(data, { value: next })}
        />
    ),
});

/**
 * The placeholder, and where it comes from: the field's own words or a translation key, chosen in one
 * place (`createLabelSourceField`) as a text's words are. The canvas draws the key's text, as the
 * game does.
 */
const TextInputPlaceholderSourceField = createLabelSourceField({
    site: TEXT_INPUT_SITE,
    label: TEXT_INPUT_PLACEHOLDER_LABEL,
    singleLine: true,
});

export function createTextInputInspector(ctx: InspectorContext) {
    type D = UIInspectorData;
    const { t } = i18nStore.getTranslator();
    const { element } = ctx;

    return createPropertyEditorSchema<D>({
        id: `ui-inspector:nl.textInput:${element.id}`,
        title: element.name ?? t("widgets.textInput.title"),
        fields: [],
        tabs: [
            {
                id: "properties",
                title: t("widgets.tabs.properties"),
                fields: [
                    defineField<D, any>({
                        id: "section.textInputContent",
                        type: "section",
                        title: t("widgets.content"),
                        fields: [
                            defineField<D, any>({
                                id: "textInput.value",
                                type: "custom",
                                label: t("widgets.textInput.value"),
                                helpText: t("widgets.textInput.valueHint"),
                                component: TextInputValueBlueprintField,
                            }),
                            defineField<D, any>({
                                id: "textInput.placeholder",
                                type: "custom",
                                label: t("widgets.textInput.placeholder"),
                                component: TextInputPlaceholderSourceField,
                            }),
                        ],
                    }),
                    defineField<D, any>({
                        id: "section.textInputBehavior",
                        type: "section",
                        title: t("widgets.textInput.sectionBehavior"),
                        fields: [
                            defineField<D, any>({
                                id: "textInput.inputMode",
                                type: "select",
                                label: t("widgets.textInput.inputMode"),
                                options: [
                                    { value: "text", label: t("widgets.textInput.inputModeText") },
                                    { value: "password", label: t("widgets.textInput.inputModePassword") },
                                    { value: "number", label: t("widgets.textInput.inputModeNumber") },
                                ],
                                getValue: (d: D) => getLiveTextInputProps(d).inputMode,
                                setValue: (d: D, value: string | number) =>
                                    patchTextInput(d, { inputMode: String(value) as UITextInputMode }),
                            }),
                            defineField<D, any>({
                                id: "textInput.maxLength",
                                type: "number",
                                label: t("widgets.textInput.maxLength"),
                                helpText: t("widgets.textInput.maxLengthHint"),
                                min: 0,
                                step: 1,
                                getValue: (d: D) => getLiveTextInputProps(d).maxLength,
                                setValue: (d: D, value: number) =>
                                    patchTextInput(d, { maxLength: Math.max(0, Math.floor(value)) }),
                            }),
                            defineField<D, any>({
                                id: "textInput.readOnly",
                                type: "toggle",
                                label: t("widgets.textInput.readOnly"),
                                getValue: (d: D) => getLiveTextInputProps(d).readOnly,
                                setValue: (d: D, value: boolean) => patchTextInput(d, { readOnly: value }),
                            }),
                            defineField<D, any>({
                                id: "textInput.disabled",
                                type: "toggle",
                                label: t("widgets.textInput.disabled"),
                                getValue: (d: D) => getLiveTextInputProps(d).disabled,
                                setValue: (d: D, value: boolean) => patchTextInput(d, { disabled: value }),
                            }),
                        ],
                    }),
                    defineField<D, any>({
                        id: "section.textInputTypography",
                        type: "section",
                        title: t("widgets.typography.title"),
                        fields: [
                            defineField<D, any>({
                                id: "textInput.fontAsset",
                                type: "fontAsset",
                                label: t("widgets.typography.font"),
                                getValue: (d: D) => getLiveTextInputProps(d).fontAssetId,
                                setValue: (d: D, value: string | null) => patchTextInput(d, { fontAssetId: value }),
                            }),
                            defineField<D, any>({
                                id: "textInput.typographyRow",
                                type: "inlineRow",
                                gap: 8,
                                wrap: true,
                                label: undefined,
                                items: [
                                    {
                                        id: "textInput.fontSize",
                                        read: (d: D) => getTextInputProps(d.element).fontSize,
                                        className: "flex-1 min-w-0",
                                        render: ({ data, onSaving }: InlineRowItemContext<D>) => (
                                            <NumericDraftEnhancedInput
                                                committedDisplay={String(getLiveTextInputProps(data).fontSize)}
                                                draftResetKey={element.id}
                                                onFiniteNumber={v => {
                                                    onSaving(true);
                                                    try {
                                                        patchTextInput(data, {
                                                            fontSize: Math.min(256, Math.max(8, v)),
                                                        });
                                                    } finally {
                                                        onSaving(false);
                                                    }
                                                }}
                                                inputMode="numeric"
                                                type="number"
                                                min={8}
                                                max={256}
                                                unit="px"
                                                className="w-full min-w-0"
                                                leftIcon={<Type className="w-4 h-4 text-fg-muted" />}
                                            />
                                        ),
                                    },
                                    {
                                        id: "textInput.lineHeight",
                                        read: (d: D) => getTextInputProps(d.element).lineHeight,
                                        className: "flex-1 min-w-0",
                                        render: ({ data, onSaving }: InlineRowItemContext<D>) => (
                                            <NumericDraftEnhancedInput
                                                committedDisplay={String(getLiveTextInputProps(data).lineHeight)}
                                                draftResetKey={element.id}
                                                onFiniteNumber={v => {
                                                    if (v <= 0) {
                                                        return;
                                                    }
                                                    onSaving(true);
                                                    try {
                                                        patchTextInput(data, {
                                                            lineHeight: Math.min(4, Math.max(0.8, v)),
                                                        });
                                                    } finally {
                                                        onSaving(false);
                                                    }
                                                }}
                                                inputMode="decimal"
                                                type="number"
                                                min={0.8}
                                                max={4}
                                                step={0.05}
                                                className="w-full min-w-0"
                                                leftIcon={<Baseline className="w-4 h-4 text-fg-muted" />}
                                                data-tip={t("widgets.typography.lineHeightHint")}
                                            />
                                        ),
                                    },
                                ],
                            }),
                            defineField<D, any>({
                                id: "textInput.weight",
                                type: "select",
                                label: t("widgets.typography.weight"),
                                options: [
                                    { value: "normal", label: t("widgets.typography.regular") },
                                    { value: "600", label: t("widgets.typography.semibold") },
                                    { value: "bold", label: t("widgets.typography.bold") },
                                ],
                                getValue: (d: D) => getLiveTextInputProps(d).fontWeight,
                                setValue: (d: D, v: string | number) =>
                                    patchTextInput(d, { fontWeight: v as TextInputWidgetProps["fontWeight"] }),
                            }),
                            defineField<D, any>({
                                id: "textInput.align",
                                type: "iconButtonGroup",
                                mode: "single",
                                label: t("widgets.typography.alignment"),
                                showLabels: false,
                                options: [
                                    {
                                        id: "left",
                                        icon: <AlignLeft className="w-4 h-4" />,
                                        label: t("widgets.typography.alignLeft"),
                                    },
                                    {
                                        id: "center",
                                        icon: <AlignCenter className="w-4 h-4" />,
                                        label: t("widgets.typography.alignCenter"),
                                    },
                                    {
                                        id: "right",
                                        icon: <AlignRight className="w-4 h-4" />,
                                        label: t("widgets.typography.alignRight"),
                                    },
                                ],
                                getValue: (d: D) => getLiveTextInputProps(d).textAlign,
                                setValue: (d: D, value: IconButtonSelection) => {
                                    if (typeof value !== "string") {
                                        return;
                                    }
                                    patchTextInput(d, { textAlign: value as TextAlign });
                                },
                            }),
                            defineField<D, any>({
                                id: "textInput.colorRow",
                                type: "inlineRow",
                                gap: 8,
                                wrap: false,
                                label: t("widgets.textInput.color"),
                                items: [
                                    {
                                        id: "textInput.colorPicker",
                                        read: (d: D) => getTextInputProps(d.element).color,
                                        render: ({ data, onSaving }: InlineRowItemContext<D>) => (
                                            <ColorPickerTrigger
                                                value={parseColorValue(getLiveTextInputProps(data).color, {
                                                    hex: "#FFFFFF",
                                                    alpha: 1,
                                                })}
                                                displayMode="icon"
                                                brandPalette
                                                allowOpacity={false}
                                                onChange={(next: ColorValue) => {
                                                    onSaving(true);
                                                    try {
                                                        patchTextInput(data, { color: serializeColorValue(next) });
                                                    } finally {
                                                        onSaving(false);
                                                    }
                                                }}
                                            />
                                        ),
                                    },
                                ],
                            }),
                        ],
                    }),
                    defineField<D, any>({
                        id: "section.appearanceAuthoring",
                        type: "section",
                        title: t("widgets.appearance.title"),
                        collapsible: true,
                        defaultCollapsed: true,
                        helpText: t("widgets.appearance.modulesHelp"),
                        fields: [
                            defineField<D, any>({
                                id: "textInput.appearance.panel",
                                type: "custom",
                                component: TextInputAppearanceField,
                            }),
                        ],
                    }),
                ],
            },
            {
                id: "interaction",
                title: t("widgets.tabs.interaction"),
                fields: [
                    defineField<D, any>({
                        id: "interaction.blueprint.readonly",
                        type: "custom",
                        label: t("widgets.blueprint.controlLabel"),
                        component: ReadonlyBlueprintSection,
                    }),
                ],
            },
        ],
    });
}
