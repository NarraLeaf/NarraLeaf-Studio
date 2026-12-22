import type { AppearanceModel } from "@shared/types/ui-editor/appearance";
import type { UIElement } from "@shared/types/ui-editor/document";
import { useLayoutEffect } from "react";
import {
    AlignCenter,
    AlignLeft,
    AlignRight,
    AlignVerticalJustifyCenter,
    AlignVerticalJustifyEnd,
    AlignVerticalJustifyStart,
    Baseline,
    Type,
} from "lucide-react";
import type {
    ColorValue,
    CustomFieldProps,
    IconButtonSelection,
    InlineRowItemContext,
} from "@/apps/workspace/modules/properties/framework/types";
import { createPropertyEditorSchema, defineField } from "@/apps/workspace/modules/properties/framework";
import { NumericDraftEnhancedInput } from "@/lib/components/inputs/NumericDraftEnhancedInput";
import { ColorPickerTrigger } from "@/apps/workspace/modules/properties/framework/fields/ColorPickerField";
import { parseColorValue, serializeColorValue } from "@/apps/workspace/modules/properties/framework/utils/colorUtils";
import type { UIInspectorData, InspectorContext } from "@/lib/ui-editor/widget-modules/types";
import { AppearanceAuthoringPanel } from "@/lib/ui-editor/widget-modules/shared/appearance/AppearanceAuthoringPanel";
import type { BlueprintValueFieldConfig } from "@/lib/ui-editor/widget-modules/shared/blueprint/BlueprintValueField";
import { createLabelSourceField } from "@/lib/ui-editor/widget-modules/shared/text/LabelSourceField";
import { ReadonlyBlueprintSection } from "@/lib/ui-editor/widget-modules/shared/blueprint/ReadonlyBlueprintSection";
import {
    createInitialButtonAppearance,
    ensureButtonAppearanceHasAllKeys,
    isUsableAppearanceModel,
} from "@/lib/ui-editor/widget-modules/shared/appearance/initialAppearanceModel";
import type { TextAlign, TextVerticalAlign, TextWrapMode } from "@/lib/ui-editor/widget-modules/builtin/text/types";
import { i18nStore, translate } from "@/lib/i18n";
import { TextRunMarksEditor } from "@/lib/ui-editor/widget-modules/shared/text/TextRunMarks";
import { BUTTON_MARKED_LABEL, BUTTON_SITE, getButtonProps } from "./helpers";
import { patchButtonAuthoringProps } from "./authoring";
import type { ButtonWidgetProps } from "./types";

/** The appearance an element of this kind is edited by: its own, with every property it can have. */
function appearanceOfButton(element: UIElement): AppearanceModel {
    const own = (element.props as { appearance?: AppearanceModel | null } | undefined)?.appearance;
    const flat = getButtonProps(element);
    return isUsableAppearanceModel(own) ? ensureButtonAppearanceHasAllKeys(own, flat) : createInitialButtonAppearance(flat);
}

/** Module-level so FieldRenderer keeps a stable component identity across schema rebuilds (preserves variant selection). */
function ButtonAppearanceField(props: CustomFieldProps<UIInspectorData>) {
    const flat = getButtonProps(props.data.element);
    const appearance = flat.appearance;
    const { documentService } = props.data;
    const element = props.data.element;

    // Deferred while read-only, and creates the model when the element has none - see
    // `ContainerAppearanceField` for both, and for why service-authored elements arrive without one.
    useLayoutEffect(() => {
        if (props.readOnly) {
            return;
        }
        const f = getButtonProps(element);
        const next = isUsableAppearanceModel(appearance)
            ? ensureButtonAppearanceHasAllKeys(appearance, f)
            : createInitialButtonAppearance(f);
        if (next !== appearance) {
            documentService.updateElementProps(element.id, {
                appearance: next,
            }, { skipHistory: true });
        }
    }, [appearance, documentService, element, props.readOnly]);

    const panelAppearance = isUsableAppearanceModel(appearance) ? appearance : createInitialButtonAppearance(flat);

    return (
        <AppearanceAuthoringPanel
            appearanceOf={appearanceOfButton}
            key={element.id}
            kind="button"
            appearance={panelAppearance}
            onReplace={next => {
                documentService.updateElementProps(element.id, {
                    appearance: next,
                });
            }}
            inspectorData={props.data}
            draftResetKey={element.id}
            readOnly={props.readOnly}
        />
    );
}

const BUTTON_LABEL_BLUEPRINT_VALUE_CONFIG: BlueprintValueFieldConfig = {
    propPath: BUTTON_SITE.textProp,
    valueType: "string",
    valueLabel: "label",
    title: "widgets.blueprintValue.buttonTextTitle",
    getDisplayName: ({ liveElement }) =>
        translate("widgets.blueprintValue.nameLabel", {
            name: liveElement.name ?? translate("widgets.defaults.button.name"),
        }),
    getLiteralValue: ({ liveElement }) => getButtonProps(liveElement).label,
    // The same box and marks a text label's content is authored with: a button's label is the same
    // kind of string, so a reading set over it is set the same way and stored the same way.
    renderLiteralEditor: ({ data, liveElement, readOnly }) => (
        <TextRunMarksEditor
            documentService={data.documentService}
            element={liveElement}
            label={BUTTON_MARKED_LABEL}
            readOnly={readOnly}
        />
    ),
};

/**
 * The button's label, and where it comes from: its own words, a translation key, or a Blueprint
 * Value - the same one choice a text's words are (`createLabelSourceField`).
 */
export const ButtonLabelSourceField = createLabelSourceField({
    site: BUTTON_SITE,
    blueprint: BUTTON_LABEL_BLUEPRINT_VALUE_CONFIG,
    label: BUTTON_MARKED_LABEL,
});

export function createButtonInspector(ctx: InspectorContext) {
    type D = UIInspectorData;
    const { t } = i18nStore.getTranslator();
    const { element, documentService } = ctx;

    const patch = (partial: Partial<ButtonWidgetProps>) => {
        const live = documentService.getDocument().elements[element.id] ?? element;
        documentService.updateElementProps(live.id, patchButtonAuthoringProps(live, partial));
    };

    return createPropertyEditorSchema<D>({
        id: `ui-inspector:nl.button:${element.id}`,
        title: element.name ?? t("widgets.button.title"),
        fields: [],
        tabs: [
            {
                id: "properties",
                title: t("widgets.tabs.properties"),
                fields: [
                    defineField<D, any>({
                        id: "section.buttonText",
                        type: "section",
                        title: t("widgets.button.sectionText"),
                        fields: [
                            defineField<D, any>({
                                id: "section.buttonContent",
                                type: "section",
                                title: t("widgets.content"),
                                fields: [
                                    // Where the label comes from - its own words, a translation key or
                                    // a Blueprint Value - is chosen inside this one field, so the box an
                                    // author types into is always the one the game reads.
                                    defineField<D, any>({
                                        id: "button.label",
                                        type: "custom",
                                        label: t("widgets.textLabel"),
                                        component: ButtonLabelSourceField,
                                    }),
                                ],
                            }),
                            defineField<D, any>({
                                id: "section.buttonTypography",
                                type: "section",
                                title: t("widgets.typography.title"),
                                fields: [
                                    defineField<D, any>({
                                        id: "button.fontAsset",
                                        type: "fontAsset",
                                        label: t("widgets.typography.font"),
                                        getValue: (d: D) => getButtonProps(d.element).fontAssetId,
                                        setValue: (_d: D, value: string | null) => {
                                            patch({ fontAssetId: value });
                                        },
                                    }),
                                    defineField<D, any>({
                                        id: "button.typographyRow",
                                        type: "inlineRow",
                                        gap: 8,
                                        wrap: true,
                                        label: undefined,
                                        items: [
                                            {
                                                id: "button.fontSize",
                                                read: (d: D) => getButtonProps(d.element).fontSize,
                                                className: "flex-1 min-w-0",
                                                render: ({ data, onSaving }: InlineRowItemContext<D>) => {
                                                    const current = getButtonProps(data.element);
                                                    return (
                                                        <NumericDraftEnhancedInput
                                                            committedDisplay={String(current.fontSize)}
                                                            draftResetKey={element.id}
                                                            onFiniteNumber={v => {
                                                                onSaving(true);
                                                                try {
                                                                    patch({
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
                                                    );
                                                },
                                            },
                                            {
                                                id: "button.lineHeight",
                                                read: (d: D) => getButtonProps(d.element).lineHeight,
                                                className: "flex-1 min-w-0",
                                                render: ({ data, onSaving }: InlineRowItemContext<D>) => {
                                                    const current = getButtonProps(data.element);
                                                    return (
                                                        <NumericDraftEnhancedInput
                                                            committedDisplay={String(current.lineHeight)}
                                                            draftResetKey={element.id}
                                                            onFiniteNumber={v => {
                                                                if (v <= 0) {
                                                                    return;
                                                                }
                                                                onSaving(true);
                                                                try {
                                                                    patch({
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
                                                    );
                                                },
                                            },
                                        ],
                                    }),
                                    defineField<D, any>({
                                        id: "button.weight",
                                        type: "select",
                                        label: t("widgets.typography.weight"),
                                        options: [
                                            { value: "normal", label: t("widgets.typography.regular") },
                                            { value: "600", label: t("widgets.typography.semibold") },
                                            { value: "bold", label: t("widgets.typography.bold") },
                                        ],
                                        getValue: (d: D) => getButtonProps(d.element).fontWeight,
                                        setValue: (_d: D, v: string | number) => {
                                            patch({
                                                fontWeight: v as ButtonWidgetProps["fontWeight"],
                                            });
                                        },
                                    }),
                                    defineField<D, any>({
                                        id: "button.wrapMode",
                                        type: "select",
                                        label: t("widgets.typography.lineWrap"),
                                        options: [
                                            { value: "word", label: t("widgets.typography.wrapWords") },
                                            { value: "character", label: t("widgets.typography.wrapCharacters") },
                                            { value: "nowrap", label: t("widgets.typography.wrapNone") },
                                        ],
                                        getValue: (d: D) => getButtonProps(d.element).textWrapMode,
                                        setValue: (_d: D, v: string | number) => {
                                            patch({ textWrapMode: String(v) as TextWrapMode });
                                        },
                                    }),
                                    defineField<D, any>({
                                        id: "button.align",
                                        type: "iconButtonGroup",
                                        mode: "single",
                                        label: t("widgets.typography.alignment"),
                                        showLabels: false,
                                        options: [
                                            { id: "left", icon: <AlignLeft className="w-4 h-4" />, label: t("widgets.typography.alignLeft") },
                                            {
                                                id: "center",
                                                icon: <AlignCenter className="w-4 h-4" />,
                                                label: t("widgets.typography.alignCenter"),
                                            },
                                            { id: "right", icon: <AlignRight className="w-4 h-4" />, label: t("widgets.typography.alignRight") },
                                        ],
                                        getValue: (d: D) => getButtonProps(d.element).textAlign,
                                        setValue: (_d: D, value: IconButtonSelection) => {
                                            if (typeof value !== "string") return;
                                            patch({ textAlign: value as TextAlign });
                                        },
                                    }),
                                    defineField<D, any>({
                                        id: "button.verticalAlign",
                                        type: "iconButtonGroup",
                                        mode: "single",
                                        label: t("widgets.typography.verticalAlignment"),
                                        showLabels: false,
                                        options: [
                                            {
                                                id: "start",
                                                icon: <AlignVerticalJustifyStart className="w-4 h-4" />,
                                                label: t("widgets.typography.alignTop"),
                                            },
                                            {
                                                id: "center",
                                                icon: <AlignVerticalJustifyCenter className="w-4 h-4" />,
                                                label: t("widgets.typography.alignMiddle"),
                                            },
                                            {
                                                id: "end",
                                                icon: <AlignVerticalJustifyEnd className="w-4 h-4" />,
                                                label: t("widgets.typography.alignBottom"),
                                            },
                                        ],
                                        getValue: (d: D) => getButtonProps(d.element).textVerticalAlign,
                                        setValue: (_d: D, value: IconButtonSelection) => {
                                            if (typeof value !== "string") return;
                                            patch({ textVerticalAlign: value as TextVerticalAlign });
                                        },
                                    }),
                                ],
                            }),
                            defineField<D, any>({
                                id: "section.buttonColor",
                                type: "section",
                                title: t("widgets.button.sectionColor"),
                                fields: [
                                    defineField<D, any>({
                                        id: "button.colorRow",
                                        type: "inlineRow",
                                        gap: 8,
                                        wrap: false,
                                        label: undefined,
                                        items: [
                                            {
                                                id: "button.colorPicker",
                                                read: (d: D) => getButtonProps(d.element).color,
                                                render: ({ data, onSaving }: InlineRowItemContext<D>) => {
                                                    const current = getButtonProps(data.element);
                                                    const stored = parseColorValue(current.color, { hex: "#FFFFFF", alpha: 1 });
                                                    const handleChange = (next: ColorValue) => {
                                                        onSaving(true);
                                                        try {
                                                            patch({ color: serializeColorValue(next) });
                                                        } finally {
                                                            onSaving(false);
                                                        }
                                                    };
                                                    return (
                                                        <ColorPickerTrigger
                                                            value={stored}
                                                            displayMode="icon"
                                                            brandPalette
                                                            allowOpacity={false}
                                                            onChange={handleChange}
                                                        />
                                                    );
                                                },
                                            },
                                        ],
                                    }),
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
                                id: "button.appearance.panel",
                                type: "custom",
                                component: ButtonAppearanceField,
                            }),
                        ],
                    }),
                    defineField<D, any>({
                        id: "section.behavior",
                        type: "section",
                        title: t("widgets.button.sectionBehavior"),
                        collapsible: true,
                        defaultCollapsed: true,
                        fields: [
                            defineField<D, any>({
                                id: "button.interactionDisabled",
                                type: "toggle",
                                label: t("widgets.button.interactionDisabled"),
                                getValue: (d: D) => Boolean(getButtonProps(d.element).interactionDisabled),
                                setValue: (_d: D, v: boolean) => patch({ interactionDisabled: v }),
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
