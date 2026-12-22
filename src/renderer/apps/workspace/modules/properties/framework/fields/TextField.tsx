import { useState, useEffect, useCallback, memo, useRef, useId } from "react";
import { isImeKeyEvent } from "@/lib/utils/imeComposition";
import { FieldLabelRow } from "./FieldLabelRow";
import { TextFieldDefinition, TextareaFieldDefinition } from "../types";
import { FIELD_INPUT_CLASS, FIELD_TEXTAREA_CLASS } from "../../fieldControlClass";
import { useFieldSaveFailure } from "./fieldSaveFailure";
import { useMixedValue } from "@/lib/components/elements/mixedValue";
import { useTranslation } from "@/lib/i18n";

interface TextFieldProps<TData> {
    field: TextFieldDefinition<TData> | TextareaFieldDefinition<TData>;
    data: TData;
    onSaving: (saving: boolean) => void;
}

/**
 * Renders a text input or textarea field
 */
function TextFieldInner<TData>({ field, data, onSaving }: TextFieldProps<TData>) {
    const inputId = useId();
    const { t } = useTranslation();
    // Held differently by several elements: shown empty, and what is typed goes to all of them.
    const mixed = useMixedValue();
    const mixedRef = useRef(mixed);
    mixedRef.current = mixed;
    const currentValue = mixed ? "" : field.getValue(data);
    const placeholder = mixed ? t("properties.layout.mixed") : field.placeholder;
    const [localValue, setLocalValue] = useState(currentValue);
    const [isSaving, setIsSaving] = useState(false);
    const dataRef = useRef(data);
    dataRef.current = data;
    const reportFailure = useFieldSaveFailure();
    // Set by Escape so the blur that follows puts the value back instead of committing it.
    const revertOnBlurRef = useRef(false);

    // Only sync when the external value actually changes
    useEffect(() => {
        if (!isSaving) {
            setLocalValue(currentValue);
        }
    }, [currentValue, isSaving]);

    const handleBlur = useCallback(async () => {
        const current = mixedRef.current ? "" : field.getValue(dataRef.current);
        if (revertOnBlurRef.current) {
            revertOnBlurRef.current = false;
            setLocalValue(current);
            return;
        }
        if (localValue !== current) {
            setIsSaving(true);
            onSaving(true);
            try {
                mixedRef.current?.touch();
                await field.setValue(dataRef.current, localValue);
            } catch (err) {
                reportFailure(field.id, err);
                setLocalValue(current);
            } finally {
                setIsSaving(false);
                onSaving(false);
            }
        }
    }, [field.id, field.getValue, field.setValue, localValue, onSaving, reportFailure]);

    const isDisabled = field.disabled || isSaving;
    const isReadOnly = field.readOnly;

    const inputClassName = `w-full ${FIELD_INPUT_CLASS} ${field.className || ""}`;
    const textAreaClassName = `w-full ${FIELD_TEXTAREA_CLASS} ${field.className || ""}`;

    if (field.type === "textarea") {
        const textareaField = field as TextareaFieldDefinition<TData>;
        return (
            <div>
                <FieldLabelRow field={field} htmlFor={inputId} />
                <textarea
                    id={inputId}
                    value={localValue}
                    onChange={(e) => setLocalValue(e.target.value)}
                    onBlur={handleBlur}
                    rows={textareaField.rows ?? 4}
                    maxLength={textareaField.maxLength}
                    placeholder={placeholder}
                    disabled={isDisabled}
                    readOnly={isReadOnly}
                    className={`${textAreaClassName} resize-none`}
                />
                {field.helpText && (
                    <p className="mt-1 text-2xs text-fg-subtle">{field.helpText}</p>
                )}
            </div>
        );
    }

    const textField = field as TextFieldDefinition<TData>;
    return (
        <div>
            <FieldLabelRow field={field} htmlFor={inputId} />
            <input
                id={inputId}
                type="text"
                value={localValue}
                onChange={(e) => setLocalValue(e.target.value)}
                onBlur={handleBlur}
                // Enter commits and Escape takes the edit back, as the number boxes beside it do;
                // a one-line box that only saved on blur left the author clicking away to finish.
                onKeyDown={(e) => {
                    if (isImeKeyEvent(e)) return;
                    if (e.key === "Enter") {
                        e.preventDefault();
                        e.currentTarget.blur();
                    } else if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        revertOnBlurRef.current = true;
                        e.currentTarget.blur();
                    }
                }}
                maxLength={textField.maxLength}
                placeholder={placeholder}
                disabled={isDisabled}
                readOnly={isReadOnly}
                className={inputClassName}
            />
            {field.helpText && (
                <p className="mt-1 text-2xs text-fg-subtle">{field.helpText}</p>
            )}
        </div>
    );
}

export const TextField = memo(TextFieldInner) as typeof TextFieldInner;
