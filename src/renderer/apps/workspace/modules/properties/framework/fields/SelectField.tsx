import { useState, useEffect, useCallback, useMemo, memo, useRef } from "react";
import { useFieldSaveFailure } from "./fieldSaveFailure";
import { FieldLabelRow } from "./FieldLabelRow";
import { SelectFieldDefinition } from "../types";
import { Select } from "@/lib/components/elements";

interface SelectFieldProps<TData> {
    field: SelectFieldDefinition<TData>;
    data: TData;
    onSaving: (saving: boolean) => void;
}

/**
 * Renders a select dropdown field
 */
function SelectFieldInner<TData>({ field, data, onSaving }: SelectFieldProps<TData>) {
    const currentValue = field.getValue(data);
    const [localValue, setLocalValue] = useState(currentValue);
    const [isSaving, setIsSaving] = useState(false);
    const dataRef = useRef(data);
    dataRef.current = data;
    const reportFailure = useFieldSaveFailure();

    useEffect(() => {
        if (!isSaving) {
            setLocalValue(currentValue);
        }
    }, [currentValue, isSaving]);

    const options = useMemo(() => {
        if (typeof field.options === "function") {
            return field.options(data);
        }
        return field.options;
    }, [field.options, data]);

    const handleChange = useCallback(
        async (value: string | number) => {
            setLocalValue(value);
            setIsSaving(true);
            onSaving(true);
            try {
                await field.setValue(dataRef.current, value);
            } catch (err) {
                reportFailure(field.id, err);
                setLocalValue(field.getValue(dataRef.current));
            } finally {
                setIsSaving(false);
                onSaving(false);
            }
        },
        [field.id, field.getValue, field.setValue, onSaving, reportFailure]
    );

    const isDisabled = field.disabled || isSaving;

    return (
        <div className={field.className}>
            <FieldLabelRow field={field} />
            <Select
                fullWidth
                options={options}
                value={localValue}
                onChange={handleChange}
                placeholder={field.placeholder}
                disabled={isDisabled}
            />
            {field.helpText && (
                <p className="mt-1 text-2xs text-fg-subtle">{field.helpText}</p>
            )}
        </div>
    );
}

export const SelectField = memo(SelectFieldInner) as typeof SelectFieldInner;
