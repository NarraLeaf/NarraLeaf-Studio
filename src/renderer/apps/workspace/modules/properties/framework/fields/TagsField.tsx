import { useState, useEffect, useCallback, useRef, memo } from "react";
import { useFieldSaveFailure } from "./fieldSaveFailure";
import { FieldLabelRow } from "./FieldLabelRow";
import { X, Plus } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { TagsFieldDefinition } from "../types";
import { FIELD_INPUT_CLASS } from "../../fieldControlClass";
import { isImeKeyEvent } from "@/lib/utils/imeComposition";
import { cn } from "@/lib/utils/cn";

interface TagsFieldProps<TData> {
    field: TagsFieldDefinition<TData>;
    data: TData;
    onSaving: (saving: boolean) => void;
}

/**
 * Renders a tags input field with add/remove functionality
 */
function TagsFieldInner<TData>({ field, data, onSaving }: TagsFieldProps<TData>) {
    const { t } = useTranslation();
    const currentTags = field.getValue(data);
    const [localTags, setLocalTags] = useState<string[]>(currentTags);
    const [newTag, setNewTag] = useState("");
    const [isSaving, setIsSaving] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const dataRef = useRef(data);
    dataRef.current = data;
    const reportFailure = useFieldSaveFailure();

    // Sync when external tags change
    useEffect(() => {
        if (!isSaving) {
            setLocalTags(currentTags);
        }
    }, [currentTags, isSaving]);

    // Refocus input after adding a tag: the field is disabled while the tag saves, which drops focus.
    // Only after an add. The field also starts out empty, and focusing it on mount pulled the caret
    // out of whatever the author had just clicked - selecting an asset put it in here, and the asset
    // panel's and the preview's keys stopped answering.
    const refocusAfterAddRef = useRef(false);
    useEffect(() => {
        if (newTag === "" && refocusAfterAddRef.current) {
            refocusAfterAddRef.current = false;
            const timer = setTimeout(() => {
                inputRef.current?.focus();
            }, 10);
            return () => clearTimeout(timer);
        }
    }, [newTag]);

    const handleAddTag = useCallback(async () => {
        const trimmed = newTag.trim();
        if (!trimmed) return;
        refocusAfterAddRef.current = true;

        // Check for duplicates (case-insensitive)
        const existingLower = localTags.map((t) => t.toLowerCase());
        if (existingLower.includes(trimmed.toLowerCase()) || field.rejectTag?.(dataRef.current, trimmed)) {
            setNewTag("");
            return;
        }

        setIsSaving(true);
        onSaving(true);
        try {
            await field.addTag(dataRef.current, trimmed);
            setLocalTags(field.getValue(dataRef.current));
            setNewTag("");
        } catch (err) {
            reportFailure(field.id, err);
        } finally {
            setIsSaving(false);
            onSaving(false);
        }
    }, [field.id, field.addTag, field.getValue, field.rejectTag, localTags, newTag, onSaving, reportFailure]);

    const handleRemoveTag = useCallback(
        async (tag: string) => {
            setIsSaving(true);
            onSaving(true);
            try {
                await field.removeTag(dataRef.current, tag);
                setLocalTags(field.getValue(dataRef.current));
            } catch (err) {
                reportFailure(field.id, err);
            } finally {
                setIsSaving(false);
                onSaving(false);
            }
        },
        [field.id, field.removeTag, field.getValue, onSaving, reportFailure]
    );

    const isDisabled = field.disabled || isSaving;
    // The chips are the stored tags as the field says to print them; a tag it does not print gets no
    // chip but stays in the list, so it survives an add and is never what a remove takes out.
    const chips = localTags.flatMap(tag => {
        const label = field.formatTag ? field.formatTag(data, tag) : tag;
        return label === null ? [] : [{ tag, label, issue: field.tagIssue?.(data, tag) ?? null }];
    });
    const hasTags = chips.length > 0;
    const issues = chips.flatMap(chip => (chip.issue ? [chip.issue] : []));

    return (
        <div className={field.className}>
            <FieldLabelRow field={field} />
            <div className="space-y-2">
                {/* No tags: no chip row. The "Add tag…" field below is the whole affordance. */}
                {hasTags && (
                    <div className="flex flex-wrap gap-1">
                        {chips.map(({ tag, label, issue }) => (
                            <span
                                key={tag}
                                className={cn(
                                    "inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md",
                                    issue ? "bg-warning/15 text-warning" : "bg-primary/20 text-primary",
                                )}
                            >
                                {label}
                                <button
                                    onClick={() => handleRemoveTag(tag)}
                                    disabled={isDisabled}
                                    className="cursor-default disabled:opacity-50"
                                    data-tip={t("properties.tags.remove")}
                                    aria-label={t("properties.tags.removeAria", { tag: label })}
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            </span>
                        ))}
                    </div>
                )}
                <div className="flex gap-1">
                    <input
                        ref={inputRef}
                        type="text"
                        value={newTag}
                        onChange={(e) => setNewTag(e.target.value)}
                        onKeyDown={(e) => {
                            if (isImeKeyEvent(e)) {
                                return;
                            }
                            if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddTag();
                            }
                        }}
                        placeholder={field.addPlaceholder ?? t("properties.tags.addPlaceholder")}
                        disabled={isDisabled}
                        className={`flex-1 ${FIELD_INPUT_CLASS}`}
                    />
                    <button
                        onClick={handleAddTag}
                        disabled={!newTag.trim() || isDisabled}
                        className="grid h-9 w-9 place-items-center bg-primary/20 hover:bg-primary/30 text-primary rounded-md transition-colors
                            disabled:opacity-50 disabled:cursor-not-allowed cursor-default"
                        data-tip={t("properties.tags.add")}
                        aria-label={t("properties.tags.add")}
                    >
                        <Plus className="w-4 h-4" />
                    </button>
                </div>
            </div>
            {issues.length > 0 && (
                <div className="mt-1 space-y-0.5">
                    {issues.map(issue => (
                        <p key={issue} className="text-2xs text-warning">{issue}</p>
                    ))}
                </div>
            )}
            {field.helpText && (
                <p className="mt-1 text-2xs text-fg-subtle">{field.helpText}</p>
            )}
        </div>
    );
}

export const TagsField = memo(TagsFieldInner) as typeof TagsFieldInner;
