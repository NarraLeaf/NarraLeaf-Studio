import { useEffect, useState } from "react";
import { FolderOpen } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { Accordion, AccordionItem, Input, InputGroup, Select, TextArea } from "@/lib/components/elements";
import { getInterface } from "@/lib/app/bridge";
import type { VcsAvailability } from "@shared/types/vcs";
import { versionControlOptions } from "../constants";
import { ProjectData, DirectoryValidationResult, ValidationErrors, VersionControlChoice } from "../types";
import { ValidationService } from "../services/validationService";

interface ProjectStepProps {
    projectData: ProjectData;
    updateProjectData: (updates: Partial<ProjectData>) => void;
    updateProjectName: (name: string) => void;
    updateAppId: (appId: string) => void;
    validationErrors: ValidationErrors;
    /** The name of the project on this machine that already uses the ID in the field, or null. */
    appIdTakenBy?: string | null;
    directoryValidation: DirectoryValidationResult | null;
    isValidatingDirectory: boolean;
    onLocationChange: (value: string) => void;
    onLocationBlur: () => Promise<unknown>;
    onLocationFocus: () => void;
    onSelectDirectory: () => Promise<void>;
    isSelectingDirectory: boolean;
    /**
     * Whether version control has already been decided by what opened this window.
     *
     * True for a project being made for a server. The field is then not drawn: a project
     * with no repository has nothing to send, so there is no choice left in it, and a
     * control with one taken answer is a control that invites a wrong one. The review page
     * names the server in its place.
     */
    versionControlSettled?: boolean;
    /** Guided tour lock: version control stays enabled so the tour can restore the project. */
    tutorialActive?: boolean;
}

/**
 * What the project is called, where it goes, and whether it is versioned.
 *
 * **The four fields that cannot be taken back, on one page.** The app id is frozen the moment the
 * project exists (the project panel shows it under a padlock), the folder is where the files land,
 * and version control decides whether the first revision records the project as created or the
 * project as it looked whenever somebody remembered. Name is here because the other three are
 * derived from it.
 *
 * Everything under "more details" is the opposite: every one of those is a field the project panel
 * edits at any time, and none of them changes what pressing Create does. They are offered because
 * typing them now is cheaper than going to find them later - not because the wizard needs them.
 */
export function ProjectStep({
    projectData,
    updateProjectData,
    updateProjectName,
    updateAppId,
    validationErrors,
    appIdTakenBy = null,
    directoryValidation,
    isValidatingDirectory,
    onLocationChange,
    onLocationBlur,
    onLocationFocus,
    onSelectDirectory,
    isSelectingDirectory,
    versionControlSettled = false,
    tutorialActive = false,
}: ProjectStepProps) {
    const { t } = useTranslation();
    const [appIdError, setAppIdError] = useState("");
    const vcsAvailability = useVcsAvailability();
    // Absent while the probe is in flight, which is the honest state: neither "available" nor
    // "not". Offering version control before the answer arrives and withdrawing it a moment later
    // is worse than a field that is briefly short one option.
    const versioningOffered = vcsAvailability?.available === true;
    const localizedVersionControlOptions = versionControlOptions
        // Removed rather than shown disabled: `Select` has no per-option disabled state, and a
        // choice that cannot be taken is not information the author of a new project needs -
        // the line under the field says why it is missing.
        .filter(option => option.value !== "lore" || versioningOffered || tutorialActive)
        .map(option => ({
            ...option,
            label: option.labelKey ? t(option.labelKey) : option.label,
        }));

    // Nobody can create a repository on this host, so the ordinary wizard must not leave the field
    // saying it will. Written back into the wizard's own data instead of only being displayed as
    // `none`, because `ProjectService.createProject` reads that data and not this render. The
    // guided tour is the exception: it always creates a versioned project so it can be restored.
    useEffect(() => {
        if (tutorialActive) {
            // The tour creates a versioned project even on a host whose probe says otherwise:
            // its final offer can only restore the project through version history.
            if (projectData.versionControl !== "lore") {
                updateProjectData({ versionControl: "lore" });
            }
            return;
        }
        if (versionControlSettled) return;
        if (vcsAvailability && !vcsAvailability.available && projectData.versionControl !== "none") {
            updateProjectData({ versionControl: "none" });
        }
    }, [tutorialActive, versionControlSettled, vcsAvailability, projectData.versionControl, updateProjectData]);

    const handleAppIdChange = (value: string) => {
        updateAppId(value);
        if (value.trim() === "") {
            setAppIdError(t("wizard.project.appIdRequired"));
        } else if (!ValidationService.validateAppId(value)) {
            setAppIdError(t("wizard.project.appIdInvalid"));
        } else {
            setAppIdError("");
        }
    };

    return (
        <div className="h-full overflow-y-auto p-5" data-tour="wizard-project-form">
            <div className="max-w-xl space-y-4">
                <div className="space-y-4" data-tour="wizard-project">
                    <InputGroup label={t("wizard.project.name")} required>
                        <Input
                            autoFocus
                            placeholder={t("wizard.project.namePlaceholder")}
                            value={projectData.name}
                            onChange={event => updateProjectName(event.target.value)}
                        />
                    </InputGroup>

                    <InputGroup
                        label={t("wizard.fields.appId")}
                        required
                        error={appIdError || (appIdTakenBy !== null ? t("wizard.project.appIdInUse", { name: appIdTakenBy }) : "")}
                        helper={t("wizard.project.appIdHelper")}
                    >
                        <Input
                            placeholder={t("wizard.project.appIdPlaceholder")}
                            value={projectData.appId}
                            onChange={event => handleAppIdChange(event.target.value)}
                            variant={appIdError || appIdTakenBy !== null ? "error" : "default"}
                            pattern="[a-z0-9-]*"
                        />
                    </InputGroup>

                    <InputGroup
                        label={t("wizard.fields.location")}
                        required
                        error={validationErrors.location || validationErrors.directory}
                        helper={isValidatingDirectory
                            ? t("wizard.project.validatingDirectory")
                            : (directoryValidation && !directoryValidation.exists
                                ? t("wizard.project.directoryWillBeCreated")
                                : undefined)}
                    >
                        <Input
                            placeholder={t("wizard.project.locationPlaceholder")}
                            value={projectData.location}
                            onChange={event => onLocationChange(event.target.value)}
                            onBlur={onLocationBlur}
                            onFocus={onLocationFocus}
                            disabled={isValidatingDirectory}
                            rightIcon={<FolderOpen className="h-4 w-4" />}
                            rightIconLabel={t("wizard.project.browseLocation")}
                            onRightIconClick={() => {
                                if (!isSelectingDirectory && !isValidatingDirectory) {
                                    void onSelectDirectory();
                                }
                            }}
                        />
                    </InputGroup>
                </div>

                {!versionControlSettled && <InputGroup
                    label={t("wizard.fields.versionControl")}
                    helper={vcsAvailability && !vcsAvailability.available
                        ? t(vcsAvailability.reason === "unsupported-platform"
                            ? "wizard.project.versionControlUnavailablePlatform"
                            : "wizard.project.versionControlUnavailableInstallation")
                        : (projectData.versionControl === "lore"
                            ? t("wizard.project.versionControlLoreHint")
                            : undefined)}
                >
                    <Select
                        options={localizedVersionControlOptions}
                        value={projectData.versionControl}
                        onChange={value => {
                            if (!tutorialActive) updateProjectData({ versionControl: value as VersionControlChoice });
                        }}
                        disabled={tutorialActive}
                        fullWidth
                        ariaLabel={t("wizard.fields.versionControl")}
                    />
                </InputGroup>}

                <Accordion className="pt-1">
                    <AccordionItem id="more" title={t("wizard.project.moreDetails")}>
                        <div className="space-y-4 pb-1 pt-2">
                            <InputGroup label={t("wizard.fields.version")} helper={t("wizard.project.versionHelper")}>
                                <Input
                                    placeholder="1.0.0"
                                    value={projectData.version}
                                    onChange={event => updateProjectData({ version: event.target.value })}
                                />
                            </InputGroup>

                            <InputGroup label={t("wizard.fields.author")}>
                                <Input
                                    placeholder={t("wizard.project.authorPlaceholder")}
                                    value={projectData.author}
                                    onChange={event => updateProjectData({ author: event.target.value })}
                                />
                            </InputGroup>

                            <InputGroup label={t("wizard.fields.website")}>
                                <Input
                                    placeholder="https://example.com"
                                    value={projectData.website}
                                    onChange={event => updateProjectData({ website: event.target.value })}
                                />
                            </InputGroup>

                            <InputGroup label={t("common.description")}>
                                <TextArea
                                    placeholder={t("wizard.project.descriptionPlaceholder")}
                                    value={projectData.description}
                                    onChange={event => updateProjectData({ description: event.target.value })}
                                    rows={3}
                                    fullWidth
                                />
                            </InputGroup>
                        </div>
                    </AccordionItem>
                </Accordion>
            </div>
        </div>
    );
}

/**
 * Whether this machine can create a Lore repository at all.
 *
 * Asked because version control is an OPTIONAL capability - Epic ships no native build for macOS
 * Intel or Windows ARM64 - and "unavailable" is a normal answer with a reason rather than an
 * error. Without this the wizard would offer, and pre-select, a choice whose only outcome on those
 * hosts is a failed `initRepository` after the project directory has already been written.
 *
 * `null` until the probe answers. A failed IPC call is treated as unavailable rather than left
 * pending: the alternative is a field stuck one option short with nothing said about why.
 */
function useVcsAvailability(): VcsAvailability | null {
    const [availability, setAvailability] = useState<VcsAvailability | null>(null);

    useEffect(() => {
        let alive = true;
        void (async () => {
            try {
                const result = await getInterface().vcs.getAvailability();
                if (!alive) return;
                setAvailability(result.success
                    ? result.data
                    : { available: false, reason: "backend-load-failed", detail: result.error });
            } catch (error) {
                if (!alive) return;
                setAvailability({ available: false, reason: "backend-load-failed", detail: String(error) });
            }
        })();
        return () => { alive = false; };
    }, []);

    return availability;
}
