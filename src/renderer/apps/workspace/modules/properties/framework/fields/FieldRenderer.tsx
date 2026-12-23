import { memo, useMemo, type ReactElement } from "react";
import { FieldLabelRow } from "./FieldLabelRow";
import { FieldDefinition } from "../types";
import { BindablePropertyField } from "@/apps/workspace/modules/properties/blueprint/BindablePropertyField";
import { isUIInspectorData, type PropertyFieldBindingMeta } from "@/apps/workspace/modules/properties/blueprint/bindingMeta";
import { TextField } from "./TextField";
import { NumberField } from "./NumberField";
import { ToggleField } from "./ToggleField";
import { SelectField } from "./SelectField";
import { TagsField } from "./TagsField";
import { InfoField } from "./InfoField";
import { SectionField } from "./SectionField";
import { ThumbnailField } from "./ThumbnailField";
import { ColorPickerField, ColorPickerGroupField } from "./ColorPickerField";
import { IconButtonGroupField } from "./IconButtonGroupField";
import { DropdownGroupField } from "./DropdownGroupField";
import { MenuTriggerField } from "./MenuTriggerField";
import { InputGroupField } from "./InputGroupField";
import { InlineRowField } from "./InlineRowField";
import { ImageFillField } from "./ImageFillField";
import { FontAssetField } from "./FontAssetField";
import type { FontAssetFieldDefinition, ImageFillFieldDefinition } from "../types";
import type { UIInspectorData } from "@/lib/ui-editor/widget-modules/types";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { needsStructuralReadOnly } from "./fieldReadOnlyStrategy";
import { useInspectorWrites } from "./inspectorWrites";
import { MixedValueScope } from "@/lib/components/elements/mixedValue";
import { useReadMixed } from "../selectionValue";

interface FieldRendererProps<TData> {
    field: FieldDefinition<TData>;
    data: TData;
    onSaving: (saving: boolean) => void;
}

function wrapBindableField<TData>(
    field: FieldDefinition<TData>,
    data: TData,
    onSaving: (saving: boolean) => void,
    inner: ReactElement,
): React.ReactNode {
    if (!field.binding || !isUIInspectorData(data)) {
        return inner;
    }
    return (
        <BindablePropertyField
            field={
                field as FieldDefinition<UIInspectorData> & {
                    binding: PropertyFieldBindingMeta;
                }
            }
            data={data}
            onSaving={onSaving}
        >
            {inner}
        </BindablePropertyField>
    );
}

/**
 * Renders the appropriate field component based on field type
 */
function FieldRendererInner<TData>({ field: definition, data, onSaving }: FieldRendererProps<TData>) {
    /**
     * A frozen workspace makes every inspector field read-only through the mechanism the framework
     * already has, rather than a second one: `readOnly` is a field-definition flag, so the whole switch
     * below inherits it from one place.
     *
     * A copy, never a write back to `definition`: field definitions come from module schemas that are
     * built once and shared, so setting the flag on the original would leave the inspector read-only
     * after the thaw.
     *
     * `readOnly` is honoured by the text, number, input-group and colour fields; the field types that
     * ignore it are the remaining gap, not a second design.
     */
    const readMixed = useReadMixed();
    const writes = useInspectorWrites();
    const freeze = useFreezeGuard(writes.scope);
    /**
     * Two reasons a field stands down, and they are not the same thing.
     *
     * A freeze is the write boundary refusing the bytes; a schema declared read-only is a view that
     * never had a write to offer, such as one half of a version comparison, whose element comes out
     * of a revision the workspace no longer holds. Both end in the same place - the author must not
     * be able to type a paragraph and be told afterwards - so they are collapsed here rather than in
     * each field.
     *
     * The second one reaches the clamp below and not only the flag, so that the flag alone is enough.
     * A field type that hands its rendering to the caller cannot honour `readOnly` itself - there is
     * nothing to thread it into - so a schema that declares a field read-only inside a workspace
     * that is not frozen would otherwise get the flag on the types that read it and nothing at all
     * around the types that cannot.
     */
    const readOnly = freeze.frozen || definition.readOnly === true;
    const field = useMemo(
        () => (readOnly ? ({ ...definition, readOnly: true } as FieldDefinition<TData>) : definition),
        [definition, readOnly],
    );

    // Check if field should be hidden
    const isHidden = useMemo(() => {
        if (field.hidden === undefined) return false;
        if (typeof field.hidden === "function") {
            return field.hidden(data);
        }
        return field.hidden;
    }, [field.hidden, field.id, data]);

    if (isHidden) {
        return null;
    }

    const read = valueReader(field);
    const rendered = (
        <MixedValueScope value={read === null ? null : readMixed(data, read)}>
            {renderFieldBody(field, data, onSaving)}
        </MixedValueScope>
    );
    if (!readOnly || !needsStructuralReadOnly(field)) {
        return rendered;
    }
    /**
     * The clamp for the field types that cannot honour `readOnly` themselves - see
     * `fieldReadOnlyStrategy` for the measurement that made this necessary, and `selfReadOnly` for
     * how a custom component that IS read-only-aware steps out of it.
     *
     * **It reaches inspection as well as writes, and there is no way to exempt a descendant**: per
     * HTML the only escape from a disabled fieldset is its first `<legend>`. So a control that must
     * keep working inside one has to not be a form control - which is what `InspectOnlyButton` is.
     *
     * A `disabled` `<fieldset>` because the disabling is then the BROWSER's, not a convention every
     * `render` callback has to remember: per HTML, every form control whose nearest ancestor fieldset is
     * disabled is itself disabled, so a bespoke inline-row `<input>` reports `disabled: true` without
     * knowing this code exists. `display: contents` keeps it out of the layout entirely, so the flex
     * rows the inline-row fields build are untouched (the disabled rule is tree-based, not layout-based)
     * - as an inline style rather than a utility class, because a wrapper whose whole job is to be
     * invisible must not depend on a class having been emitted into the stylesheet.
     * Rendered only around a field that is read-only, so the editable path is byte-for-byte what it
     * was.
     */
    return (
        <fieldset disabled aria-readonly style={{ display: "contents" }}>
            {rendered}
        </fieldset>
    );
}

/**
 * What a field of one value reads, or null for one that holds several and tells them apart itself.
 */
function valueReader<TData>(field: FieldDefinition<TData>): ((data: TData) => unknown) | null {
    if (field.type === "custom") {
        return field.read ?? null;
    }
    return "getValue" in field && typeof field.getValue === "function" ? field.getValue as (data: TData) => unknown : null;
}

/** The switch itself, split out so the read-only clamp above has something to wrap. */
function renderFieldBody<TData>(
    field: FieldDefinition<TData>,
    data: TData,
    onSaving: (saving: boolean) => void,
): React.ReactNode {
    switch (field.type) {
        case "text":
        case "textarea":
            return wrapBindableField(
                field,
                data,
                onSaving,
                <TextField field={field} data={data} onSaving={onSaving} />,
            );

        case "number":
            return wrapBindableField(
                field,
                data,
                onSaving,
                <NumberField field={field} data={data} onSaving={onSaving} />,
            );

        case "toggle":
            return wrapBindableField(
                field,
                data,
                onSaving,
                <ToggleField field={field} data={data} onSaving={onSaving} />,
            );

        case "select":
            return wrapBindableField(
                field,
                data,
                onSaving,
                <SelectField field={field} data={data} onSaving={onSaving} />,
            );

        case "tags":
            return <TagsField field={field} data={data} onSaving={onSaving} />;

        case "info":
            return <InfoField field={field} data={data} />;

        case "section":
            return <SectionField field={field} data={data} onSaving={onSaving} />;

        case "thumbnail":
            return <ThumbnailField field={field} data={data} onSaving={onSaving} />;

        case "colorPicker":
            return <ColorPickerField field={field} data={data} onSaving={onSaving} />;

        case "colorPickerGroup":
            return <ColorPickerGroupField field={field} data={data} onSaving={onSaving} />;

        case "iconButtonGroup":
            return <IconButtonGroupField field={field} data={data} onSaving={onSaving} />;

        case "dropdownGroup":
            return <DropdownGroupField field={field} data={data} onSaving={onSaving} />;

        case "menuTrigger":
            return <MenuTriggerField field={field} data={data} onSaving={onSaving} />;

        case "inputGroup":
            return <InputGroupField field={field} data={data} onSaving={onSaving} />;

        case "inlineRow":
            return <InlineRowField field={field} data={data} onSaving={onSaving} />;

        case "imageFill":
            return (
                <ImageFillField
                    field={field as ImageFillFieldDefinition<UIInspectorData>}
                    data={data as UIInspectorData}
                    onSaving={onSaving}
                />
            );

        case "fontAsset":
            return (
                <FontAssetField
                    field={field as FontAssetFieldDefinition<UIInspectorData>}
                    data={data as UIInspectorData}
                    onSaving={onSaving}
                />
            );

        case "custom": {
            const CustomComponent = field.component;
            return (
                <div className={field.className}>
                    <FieldLabelRow field={field} />
                    {/* The scope is the whole field's; what is inside tells its own values apart. */}
                    <MixedValueScope value={null}>
                        <CustomComponent
                            data={data}
                            onChange={() => {
                                // Custom components handle their own state
                            }}
                            disabled={field.disabled}
                            readOnly={field.readOnly}
                        />
                    </MixedValueScope>
                </div>
            );
        }

        default:
            return null;
    }
}

// Memoize to prevent unnecessary re-renders
export const FieldRenderer = memo(FieldRendererInner) as typeof FieldRendererInner;
