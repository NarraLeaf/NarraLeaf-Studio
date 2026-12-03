import { useState, useCallback, useRef, memo, type PointerEvent } from "react";
import { beginNumberScrub } from "@/lib/components/inputs/numericExpression";
import { FieldLabelRow } from "./FieldLabelRow";
import { NumberFieldDefinition } from "../types";
import { DeferredNumberInput } from "@/lib/components/inputs/DeferredNumberInput";
import { FIELD_INPUT_CLASS } from "../../fieldControlClass";

interface NumberFieldProps<TData> {
    field: NumberFieldDefinition<TData>;
    data: TData;
    onSaving: (saving: boolean) => void;
}

/**
 * Renders a number input field
 */
function NumberFieldInner<TData>({ field, data, onSaving }: NumberFieldProps<TData>) {
    const currentValue = field.getValue(data);
    const [isSaving, setIsSaving] = useState(false);
    const decimalPlaces = field.decimalPlaces;
    const formatValue =
        typeof decimalPlaces === "number"
            ? (value: number) => value.toFixed(decimalPlaces)
            : undefined;

    const handleSaving = useCallback(
        (saving: boolean) => {
            setIsSaving(saving);
            onSaving(saving);
        },
        [onSaving]
    );

    const handleCommit = useCallback(
        (value: number) => {
            return field.setValue(data, value);
        },
        [field, data]
    );

    // Not disabled while saving: disabling the focused input drops the caret, so "type, Enter, type
    // again" lost the field after the first Enter. `isSaving` still reaches the panel's indicator.
    void isSaving;
    const isDisabled = field.disabled;
    const isReadOnly = field.readOnly;

    // Drag the label sideways to change the value - every number field, not only the ones drawn
    // with an icon to grab. Previewed in the box while dragging, written once on release.
    const [scrubValue, setScrubValue] = useState<number | null>(null);
    const committingRef = useRef(false);
    const clamp = useCallback((value: number) => {
        let next = value;
        if (typeof field.min === "number") next = Math.max(field.min, next);
        if (typeof field.max === "number") next = Math.min(field.max, next);
        return next;
    }, [field.min, field.max]);
    const handleScrub = useCallback((event: PointerEvent<HTMLLabelElement>) => {
        if (event.button !== 0 || typeof currentValue !== "number" || !Number.isFinite(currentValue)) {
            return;
        }
        beginNumberScrub(event, {
            start: currentValue,
            onPreview: value => setScrubValue(clamp(value)),
            onCommit: value => {
                committingRef.current = true;
                void Promise.resolve(handleCommit(clamp(value))).finally(() => {
                    committingRef.current = false;
                    setScrubValue(null);
                });
            },
            onEnd: () => queueMicrotask(() => {
                if (!committingRef.current) setScrubValue(null);
            }),
        });
    }, [clamp, currentValue, handleCommit]);

    return (
        <div>
            <FieldLabelRow field={field} onScrubPointerDown={isDisabled || isReadOnly ? undefined : handleScrub} />
            <DeferredNumberInput
                value={scrubValue ?? currentValue}
                onCommit={handleCommit}
                min={field.min}
                max={field.max}
                step={field.step}
                placeholder={field.placeholder}
                disabled={isDisabled}
                readOnly={isReadOnly}
                inputClassName={`w-full ${FIELD_INPUT_CLASS}
                    [appearance:textfield] [-moz-appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none
                    ${field.className || ""}`}
                onSaving={handleSaving}
                formatValue={formatValue}
            />
            {field.helpText && (
                <p className="mt-1 text-2xs text-fg-subtle">{field.helpText}</p>
            )}
        </div>
    );
}

export const NumberField = memo(NumberFieldInner) as typeof NumberFieldInner;
