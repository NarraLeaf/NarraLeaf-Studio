import type { UIElement } from "@shared/types/ui-editor/document";
import type { AppearanceModel, AppearancePropertyGroup, AppearanceRowValue } from "@shared/types/ui-editor/appearance";
import { normalizeElementEffectValues } from "@shared/types/ui-editor/effects";
import {
    clampTextInputValue,
    defaultTextInputWidgetProps,
    normalizeTextInputProps,
    type UITextInputWidgetProps,
} from "@shared/types/ui-editor/textInput";
import { requireUITextSite } from "@shared/types/ui-editor/textSource";
import type { MarkedLabelProps } from "@/lib/ui-editor/widget-modules/shared/text/markedLabel";
import { defaultButtonWidgetProps, type ButtonWidgetProps } from "../button/types";

/**
 * Element props for `nl.textInput`: the shared field contract plus the button's chrome and
 * typography prop names.
 *
 * The names are not a coincidence - the widget reuses the `kind: "button"` appearance model, and
 * `CompactButtonAppearance` / `resolveButtonVisualProps` read the flat baseline through
 * `getButtonProps(element)`. Renaming any chrome prop here silently detaches the appearance panel.
 * The button's own text props (`label`, its localization pair, vertical align, wrap) are omitted:
 * a single-line field has one line of text and its player-facing string is the runtime value.
 */
export type TextInputWidgetProps = UITextInputWidgetProps &
    Omit<
        ButtonWidgetProps,
        "label" | "localizationKey" | "textVerticalAlign" | "textWrapMode"
    >;

export const defaultTextInputElementProps: TextInputWidgetProps = {
    ...defaultTextInputWidgetProps,

    fontSize: 16,
    color: "#e5e7eb",
    fontWeight: "normal",
    lineHeight: 1.4,
    fontAssetId: null,

    backgroundColor: "#1f2937",
    fillType: "color",
    fillOpacity: 1,
    fillVisible: true,
    imageFill: undefined,
    backgroundImage: "",
    backgroundFit: "cover",
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#4b5563",
    borderStyle: "solid",
    paddingX: 10,
    paddingY: 6,
    clipContent: true,
    cursor: "auto",

    transformOffsetX: 0,
    transformOffsetY: 0,
    transformScale: 1,
    transformRotation: 0,
    transformOpacity: 1,

    effects: { ...defaultButtonWidgetProps.effects },
};

export function getTextInputProps(element: UIElement): TextInputWidgetProps {
    const raw = (element.props ?? {}) as Partial<TextInputWidgetProps>;
    return {
        ...defaultTextInputElementProps,
        ...raw,
        // Normalized last: the shared contract owns clamping (value vs. max length, input mode, align).
        ...normalizeTextInputProps(element.props),
        effects: normalizeElementEffectValues(raw.effects ?? defaultTextInputElementProps.effects),
    };
}

/**
 * Bare prop patch for `UIDocumentService.updateElementProps`, which already merges.
 * Spreading the element's other props back in would let a stale inspector closure resurrect
 * sibling values that changed in between, so only the touched keys are returned - plus a
 * re-clamped `value` when either side of the value/max-length pair moves.
 */
export function patchTextInputProps(
    element: UIElement,
    partial: Partial<TextInputWidgetProps>,
): Record<string, unknown> {
    const next: Record<string, unknown> = { ...partial };
    if ("value" in partial || "maxLength" in partial) {
        const current = getTextInputProps(element);
        next.value = clampTextInputValue(
            partial.value ?? current.value,
            partial.maxLength ?? current.maxLength,
        );
    }
    return next;
}

const TYPOGRAPHY_KEYS = ["fontAssetId", "fontSize", "fontWeight", "color", "lineHeight"] as const;
type TypographyKey = (typeof TYPOGRAPHY_KEYS)[number];

const baseRow = (group: AppearancePropertyGroup | undefined) =>
    group?.rows.find(row => !row.conditions || Object.keys(row.conditions).length === 0);

function defaultRowValue(model: AppearanceModel, key: TypographyKey): AppearanceRowValue | undefined {
    const variant = model.variants.find(item => item.id === model.defaultVariantId) ?? model.variants[0];
    return baseRow(variant?.propertyGroups.find(group => group.key === key))?.value;
}

/**
 * The appearance with its default typography set to what the props say.
 *
 * Both hold the font, size, weight, colour and line height. The props are what the field is drawn
 * with, and a project can hold an appearance whose rows still carry the values the field was created
 * with, because the size was changed in the props alone. A row holding that same leftover value in
 * another state or on hover was copied from the default, so it follows as well; a row holding any
 * other value was set for that state and stays.
 */
export function withPropsTypography(model: AppearanceModel, props: TextInputWidgetProps): AppearanceModel {
    const stale = TYPOGRAPHY_KEYS.flatMap(key => {
        const row = defaultRowValue(model, key);
        const value: AppearanceRowValue = props[key] ?? null;
        return row === undefined || row === value ? [] : [{ key: key as string, row, value }];
    });
    if (stale.length === 0) {
        return model;
    }
    return {
        ...model,
        variants: model.variants.map(variant => ({
            ...variant,
            propertyGroups: variant.propertyGroups.map(group => {
                const found = stale.find(item => item.key === group.key);
                return found
                    ? { ...group, rows: group.rows.map(row => (row.value === found.row ? { ...row, value: found.value } : row)) }
                    : group;
            }),
        })),
    };
}

/** The props an appearance's default typography stands for: what an edit made there writes beside it. */
export function typographyPropsOf(model: AppearanceModel): Partial<TextInputWidgetProps> {
    return Object.fromEntries(TYPOGRAPHY_KEYS.flatMap(key => {
        const value = defaultRowValue(model, key);
        return value === undefined ? [] : [[key, value]];
    }));
}

/** The placeholder's site (`textSites.ts`): its own words, or a translation key. */
export const TEXT_INPUT_SITE = requireUITextSite("nl.textInput");

/**
 * A placeholder as the source field reads and writes it: a plain string with no marks, since the
 * field it stands in is one line of plain text.
 */
export const TEXT_INPUT_PLACEHOLDER_LABEL: MarkedLabelProps = {
    read: element => {
        const props = getTextInputProps(element);
        return { text: props.placeholder, rich: undefined, color: props.color };
    },
    write: text => ({ placeholder: text }),
};

/**
 * Widen text-input props to the `ButtonWidgetProps` shape the shared button appearance helpers
 * (`createInitialButtonAppearance`, `ensureButtonAppearanceHasAllKeys`) are typed against.
 * Only the chrome keys in `BUTTON_KEY_ORDER` are ever read from the result.
 */
export function textInputButtonBaselineProps(p: TextInputWidgetProps): ButtonWidgetProps {
    return {
        ...defaultButtonWidgetProps,
        ...p,
        label: "",
    };
}
