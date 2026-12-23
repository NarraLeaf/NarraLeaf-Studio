import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { PROJECT_SETTINGS_FREEZE_SCOPE } from "../projectSettingsFreeze";
import { EnhancedInput } from "@/lib/components/inputs/EnhancedInput";
import { TextArea } from "@/lib/components/elements";
import type { ProjectMetadata } from "@/lib/workspace/project/project";
import { SettingsGroup } from "../components/SettingsGroup";
import type { ProjectSectionProps } from "./types";

type MetadataTextKey = "version" | "author" | "website" | "copyright" | "copyrightText" | "description";

export function ProjectDetailsSection({ projectService, uiService, config, onConfigChange }: ProjectSectionProps) {
    const { t } = useTranslation();
    const metadata = config.metadata ?? {};

    const commitName = useCallback(async (value: string) => {
        const nextName = value.trim();
        if (!nextName) {
            uiService?.showNotification(t("project.details.nameRequired"), "warning");
            throw new Error("empty-name");
        }
        const next = await projectService.updateProjectName(nextName);
        onConfigChange(next);
    }, [onConfigChange, projectService, uiService, t]);

    const commitMetadata = useCallback(async (key: MetadataTextKey, value: string) => {
        const next = await projectService.updateProjectMetadata({ [key]: value } as Partial<ProjectMetadata>);
        onConfigChange(next);
    }, [onConfigChange, projectService]);

    return (
        <SettingsGroup title={t("project.group.details")}>
            {/* Its own gap: these are labelled text fields, not the bordered rows the rest of the
                page is made of, and they read as one form only when the label of each sits closer
                to its own input than to the field above. */}
            <div className="grid gap-3">
                <DetailField
                    label={t("project.details.nameLabel")}
                    initialValue={config.name ?? ""}
                    required
                    placeholder={t("project.details.namePlaceholder")}
                    onCommit={commitName}
                    onError={message => uiService?.showNotification(message, "error")}
                />

                <ReadOnlyField
                    label={t("project.details.identifierLabel")}
                    value={config.identifier ?? ""}
                    helper={t("project.details.identifierHelper")}
                />

                <DetailField
                    label={t("project.details.versionLabel")}
                    initialValue={metadata.version ?? ""}
                    placeholder="1.0.0"
                    onCommit={value => commitMetadata("version", value)}
                    onError={message => uiService?.showNotification(message, "error")}
                />

                <DetailField
                    label={t("project.details.authorLabel")}
                    initialValue={metadata.author ?? ""}
                    placeholder={t("project.details.authorPlaceholder")}
                    onCommit={value => commitMetadata("author", value)}
                    onError={message => uiService?.showNotification(message, "error")}
                />

                <DetailField
                    label={t("project.details.websiteLabel")}
                    initialValue={metadata.website ?? ""}
                    placeholder="https://example.com"
                    onCommit={value => commitMetadata("website", value)}
                    onError={message => uiService?.showNotification(message, "error")}
                />

                {/* Was only ever editable inside the build dialog, which meant the one line that ends
                    up in the packaged app's file properties could not be written without opening a
                    dialog about producing a build. Same service, same field, same file. */}
                <DetailField
                    label={t("project.details.copyrightLabel")}
                    initialValue={metadata.copyright ?? ""}
                    placeholder={t("project.details.copyrightPlaceholder")}
                    onCommit={value => commitMetadata("copyright", value)}
                    onError={message => uiService?.showNotification(message, "error")}
                />

                {/* The notice a player opens, as opposed to the line above that goes into the
                    binary's file properties. Shipped as `COPYRIGHT.txt` beside the game, so it is
                    the one place fonts, music and asset credits can travel with the build. */}
                <DetailField
                    label={t("project.details.copyrightTextLabel")}
                    initialValue={metadata.copyrightText ?? ""}
                    placeholder={t("project.details.copyrightTextPlaceholder")}
                    helper={t("project.details.copyrightTextHelper")}
                    multiline
                    rows={6}
                    onCommit={value => commitMetadata("copyrightText", value)}
                    onError={message => uiService?.showNotification(message, "error")}
                />

                <DetailField
                    label={t("common.description")}
                    initialValue={metadata.description ?? ""}
                    placeholder={t("project.details.descriptionPlaceholder")}
                    multiline
                    onCommit={value => commitMetadata("description", value)}
                    onError={message => uiService?.showNotification(message, "error")}
                />
            </div>
        </SettingsGroup>
    );
}

/**
 * Labeled text field that commits its draft on blur (and Enter, for single-line
 * fields) when the value has changed. On a failed commit the draft reverts to
 * the last persisted value.
 *
 * A blur while this field's previous write is still on its way is sent too, rather than dropped:
 * the project service lands the two in order, so the last text the author left in the field is the
 * text that stays.
 */
function DetailField({
    label,
    initialValue,
    onCommit,
    onError,
    placeholder,
    helper,
    required = false,
    multiline = false,
    rows = 3,
}: {
    label: string;
    initialValue: string;
    onCommit: (value: string) => Promise<void>;
    onError?: (message: string) => void;
    placeholder?: string;
    /** One line under the field, for a field whose effect is not visible from its name. */
    helper?: string;
    required?: boolean;
    multiline?: boolean;
    rows?: number;
}) {
    const { t } = useTranslation();
    // Name, version, author, website and description all commit to `project.json` on blur - which is
    // the trap: a frozen field takes the whole edit and only refuses at the blur nobody watches. So the
    // field is disabled rather than merely refused, and the reason is on it.
    const freeze = useFreezeGuard(PROJECT_SETTINGS_FREEZE_SCOPE);
    const frozen = freeze.writes();
    const [draft, setDraft] = useState(initialValue);
    // This field's writes still on their way. Drives the spinner, and holds the field off the stored
    // value until the last of them has answered: one landing ahead of a newer one would otherwise
    // put its older text back for a moment.
    const [inFlight, setInFlight] = useState(0);
    // The text the latest of those writes carries, which is what a blur with nothing new compares to.
    const sending = useRef<string | null>(null);
    const generation = useRef(0);
    // Typed since the field last took the stored value, and not yet sent. The stored value moving
    // underneath (this field's own earlier write landing, or a reload) must not take that away.
    const edited = useRef(false);
    // Set by Escape for the blur it causes: that blur runs the handler this render created, which
    // still holds the typed draft, so without it the edit Escape abandons is the one that is sent.
    const abandoning = useRef(false);

    useEffect(() => {
        if (!edited.current && inFlight === 0) {
            setDraft(initialValue);
        }
    }, [initialValue, inFlight]);

    const edit = useCallback((value: string) => {
        edited.current = true;
        setDraft(value);
    }, []);

    const commit = useCallback(async () => {
        edited.current = false;
        if (abandoning.current) {
            abandoning.current = false;
            return;
        }
        if (draft === (sending.current ?? initialValue)) {
            return;
        }
        const token = ++generation.current;
        sending.current = draft;
        setInFlight(count => count + 1);
        try {
            await onCommit(multiline ? draft : draft.trim());
        } catch (error) {
            // The draft goes back to the stored value by itself once nothing is in flight (the effect
            // above) - unless the author has started typing again, which is theirs to keep.
            if (error instanceof Error && error.message !== "empty-name") {
                onError?.(error.message);
            } else if (!(error instanceof Error)) {
                onError?.(String(error));
            }
        } finally {
            if (generation.current === token) {
                sending.current = null;
            }
            setInFlight(count => count - 1);
        }
    }, [draft, initialValue, multiline, onCommit, onError]);

    // Back to what the field last stood for: the text still being written, if there is one, rather
    // than the stored value it is about to replace. The blur is what ends the edit; `abandoning` is
    // what stops that blur from sending the draft this render still holds.
    const abandon = useCallback((field: HTMLInputElement | HTMLTextAreaElement) => {
        abandoning.current = true;
        edited.current = false;
        setDraft(sending.current ?? initialValue);
        field.blur();
    }, [initialValue]);

    return (
        <label className="grid gap-1.5" data-tip={frozen["data-tip"]}>
            <div className="flex items-center gap-1.5">
                <span className="text-2xs text-fg-muted">{label}</span>
                {required ? <span className="text-2xs text-fg-subtle">{t("project.details.required")}</span> : null}
                {inFlight > 0 ? <Loader2 className="h-3 w-3 animate-spin text-fg-subtle" /> : null}
            </div>
            {multiline ? (
                <TextArea
                    value={draft}
                    onChange={event => edit(event.target.value)}
                    onFocus={() => {
                        abandoning.current = false;
                    }}
                    onBlur={() => void commit()}
                    onKeyDown={event => {
                        // Enter is a line break here, so only Escape ends the edit early.
                        if (event.key === "Escape") {
                            abandon(event.currentTarget);
                        }
                    }}
                    placeholder={placeholder}
                    rows={rows}
                    fullWidth
                    disabled={frozen.disabled}
                />
            ) : (
                <EnhancedInput
                    value={draft}
                    onChange={edit}
                    disabled={frozen.disabled}
                    onFocus={() => {
                        abandoning.current = false;
                    }}
                    onBlur={() => void commit()}
                    onKeyDown={event => {
                        if (event.key === "Enter") {
                            event.currentTarget.blur();
                        }
                        if (event.key === "Escape") {
                            abandon(event.currentTarget);
                        }
                    }}
                    placeholder={placeholder}
                />
            )}
            {helper ? <span className="text-2xs text-fg-subtle">{helper}</span> : null}
        </label>
    );
}

function ReadOnlyField({
    label,
    value,
    helper,
}: {
    label: string;
    value: string;
    helper?: string;
}) {
    return (
        <div className="grid gap-1.5">
            <span className="text-2xs text-fg-muted">{label}</span>
            <div className="flex min-w-0 items-center gap-2 rounded-md border border-edge bg-fill-subtle px-2.5 py-1.5">
                <Lock className="h-3.5 w-3.5 shrink-0 text-fg-subtle" />
                <span className="min-w-0 truncate text-sm text-fg-muted">{value || "—"}</span>
            </div>
            {helper ? <span className="text-2xs text-fg-subtle">{helper}</span> : null}
        </div>
    );
}
