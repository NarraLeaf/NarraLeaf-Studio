import { useEffect, useMemo, useState } from "react";
import { AlertCircle, AlertTriangle, X } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { AppLayout } from "@/lib/components/layout";
import { Button, IconButton } from "@/lib/components/elements";
import { ConfirmModal } from "@/lib/components/elements/Modal";
import { WizardNavigation, WizardSteps } from "./components";
import { useProjectWizard } from "./hooks/useProjectWizard";
import { useProjectTemplates } from "./bundledProjectTemplates";
import { CloneStep } from "./steps/CloneStep";
import { ImportStep } from "./steps/ImportStep";
import { OriginStep } from "./steps/OriginStep";
import { ProjectStep } from "./steps/ProjectStep";
import { ReviewStep } from "./steps/ReviewStep";
import { SourceStep } from "./steps/SourceStep";
import { StageStep } from "./steps/StageStep";
import { StepConfig, WizardStep } from "./types";
import type { TranslationKey } from "@shared/i18n";

/**
 * The rail label each page carries, keyed by page.
 *
 * Every page of every flow is named here rather than per flow: a page belongs to whichever flows
 * list it, and naming it twice is how the same step ends up called two things.
 */
const STEP_LABEL_KEYS: Record<WizardStep, TranslationKey> = {
    origin: "wizard.steps.origin",
    project: "wizard.steps.project",
    stage: "wizard.steps.stage",
    review: "wizard.steps.review",
    source: "wizard.steps.source",
    clone: "wizard.steps.clone",
    import: "wizard.steps.import",
};

/**
 * Main Project Wizard Application Component
 */
export function ProjectWizardApp() {
    const { t } = useTranslation();
    const templates = useProjectTemplates();

    const {
        currentStep,
        steps: stepKeys,
        flow,
        setFlow,
        remote,
        projectData,
        validationErrors,
        directoryValidation,
        isValidatingDirectory,
        isSelectingDirectory,
        isSelectingPackage,
        isCreatingProject,
        creationError,
        versionControlWarning,
        cloneStatus,
        cloneFailure,
        importStatus,
        importFailure,
        publishTo,
        addressGiven,
        givenTitle,
        updateProjectName,
        updateAppId,
        updateProjectData,
        updateRemoteUrl,
        handleLocationChange,
        handleLocationBlur,
        handleLocationFocus,
        handleSelectDirectory,
        cloneProject,
        importProject,
        selectPackage,
        nextStep,
        prevStep,
        goBackTo,
        createProject,
        canProceed,
        clearCreationError,
        appIdTakenBy,
    } = useProjectWizard();

    // The first page of the create flow is two questions in two columns, and its rail label
    // names the left one. A project being made for a server has that one answered already,
    // so what is left on the page is the templates - and the rail says so, rather than
    // labelling a page after a column that is not on it.
    const steps: StepConfig[] = stepKeys.map(key => ({
        key,
        label: t(key === "origin" && publishTo !== null ? "wizard.steps.template" : STEP_LABEL_KEYS[key]),
    }));

    /**
     * The template the author picked, once the list has arrived.
     *
     * Resolved here rather than in each page because two of them need it for different reasons -
     * the stage page needs the sizes it allows, the review page needs its name - and a second
     * lookup is a second chance to disagree about what "picked" means.
     */
    const selectedTemplate = useMemo(
        () => templates.find(template => template.id === projectData.template) ?? null,
        [templates, projectData.template],
    );

    const handleCreateProject = async () => {
        const result = await createProject();
        // On success `closeWith()` in projectService closes the window; on failure the message is
        // already on screen through `creationError`.
        if (!result.success) {
            console.error("Failed to create project:", result.error);
        }
    };

    /**
     * The last page's action, whichever flow it belongs to.
     *
     * Clone and import report into their own pages rather than into the shared error panel below:
     * both have a "this is not a Studio project" failure that needs the destination path beside
     * it, and those are the pages that have it.
     */
    const handleFinish = () => {
        // The project is already on disk; the last button now only opens it.
        if (versionControlWarning) {
            versionControlWarning.open();
            return;
        }
        if (flow === "clone") {
            void cloneProject();
            return;
        }
        if (flow === "import") {
            void importProject();
            return;
        }
        void handleCreateProject();
    };

    const busy = isCreatingProject || cloneStatus !== "idle" || importStatus !== "idle";
    const proceedable = canProceed();
    const isLastStep = stepKeys.indexOf(currentStep) === stepKeys.length - 1;

    // Something typed or picked that closing the window would throw away.
    const filledIn = Boolean(
        projectData.name.trim() || projectData.description.trim() || projectData.author.trim()
        || projectData.remoteUrl.trim() || projectData.packagePath.trim(),
    );
    const [confirmingCancel, setConfirmingCancel] = useState(false);
    const cancel = () => {
        if (busy) return;
        if (filledIn) {
            setConfirmingCancel(true);
            return;
        }
        window.close();
    };

    // Why the primary button is grey, where there is a reason the page does not already show.
    const blockedHint = currentStep === "origin" && flow === "create" && !projectData.template
        ? t("wizard.nav.pickTemplate")
        : null;

    // Return moves on and Escape cancels, as in any dialog - except inside a multi-line field or on
    // a focused control, where those keys already mean something, or while a dialog is open on top.
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.isComposing || event.defaultPrevented || confirmingCancel) return;
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (document.querySelector("[role=\"dialog\"], [role=\"listbox\"], [role=\"menu\"]")) return;
            const target = event.target instanceof Element ? event.target : null;
            if (event.key === "Escape") {
                event.preventDefault();
                cancel();
                return;
            }
            if (event.key !== "Enter" || event.shiftKey) return;
            if (target?.closest("textarea, button, a, select, [role=\"combobox\"], [contenteditable=\"true\"]")) return;
            if (!proceedable || busy) return;
            event.preventDefault();
            if (isLastStep) handleFinish();
            else void nextStep();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    });

    const renderStepContent = () => {
        switch (currentStep) {
            case "origin":
                return (
                    <OriginStep
                        projectData={projectData}
                        updateProjectData={updateProjectData}
                        flow={flow}
                        onFlowChange={setFlow}
                        templates={templates}
                        settled={publishTo !== null}
                    />
                );
            case "project":
                return (
                    <ProjectStep
                        projectData={projectData}
                        updateProjectData={updateProjectData}
                        updateProjectName={updateProjectName}
                        updateAppId={updateAppId}
                        validationErrors={validationErrors}
                        appIdTakenBy={appIdTakenBy}
                        directoryValidation={directoryValidation}
                        isValidatingDirectory={isValidatingDirectory}
                        onLocationChange={handleLocationChange}
                        onLocationBlur={handleLocationBlur}
                        onLocationFocus={handleLocationFocus}
                        onSelectDirectory={handleSelectDirectory}
                        isSelectingDirectory={isSelectingDirectory}
                        versionControlSettled={publishTo !== null}
                    />
                );
            case "stage":
                return (
                    <StageStep
                        projectData={projectData}
                        updateProjectData={updateProjectData}
                        templateStageSizes={selectedTemplate?.stageSizes ?? []}
                    />
                );
            case "review":
                return <ReviewStep projectData={projectData} template={selectedTemplate} publishTo={publishTo} />;
            case "source":
                return (
                    <SourceStep
                        projectData={projectData}
                        remote={remote}
                        updateRemoteUrl={updateRemoteUrl}
                        validationErrors={validationErrors}
                        directoryValidation={directoryValidation}
                        isValidatingDirectory={isValidatingDirectory}
                        onLocationChange={handleLocationChange}
                        onLocationBlur={handleLocationBlur}
                        onLocationFocus={handleLocationFocus}
                        onSelectDirectory={handleSelectDirectory}
                        isSelectingDirectory={isSelectingDirectory}
                        addressGiven={addressGiven}
                        givenTitle={givenTitle}
                    />
                );
            case "clone":
                return (
                    <CloneStep
                        projectData={projectData}
                        remote={remote}
                        givenTitle={givenTitle}
                        cloneStatus={cloneStatus}
                        cloneFailure={cloneFailure}
                    />
                );
            case "import":
                return (
                    <ImportStep
                        projectData={projectData}
                        importStatus={importStatus}
                        importFailure={importFailure}
                        validationErrors={validationErrors}
                        directoryValidation={directoryValidation}
                        isValidatingDirectory={isValidatingDirectory}
                        onSelectPackage={selectPackage}
                        isSelectingPackage={isSelectingPackage}
                        onSelectDirectory={handleSelectDirectory}
                        isSelectingDirectory={isSelectingDirectory}
                    />
                );
            default:
                return null;
        }
    };

    return (
        <AppLayout title={t("wizard.appTitle")}>
            <div className="flex h-full flex-col">
                <div className="flex min-h-0 flex-1">
                    <WizardSteps steps={steps} currentStep={currentStep} onGoBack={busy ? undefined : goBackTo} />
                    <div className="flex min-w-0 flex-1 flex-col">
                        <div className="min-h-0 flex-1">{renderStepContent()}</div>

                        {versionControlWarning && (
                            <div className="mx-5 mb-3 flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 p-3">
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                                <p className="min-w-0 flex-1 break-words text-xs text-fg">
                                    {t("wizard.versionControlFailed", { error: versionControlWarning.error })}
                                </p>
                                <Button size="sm" variant="primary" onClick={versionControlWarning.open}>
                                    {t("wizard.openCreatedProject")}
                                </Button>
                            </div>
                        )}

                        {creationError && (
                            <div className="mx-5 mb-3 flex items-start gap-2 rounded-md border border-danger/20 bg-danger/10 p-3">
                                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                                <p className="min-w-0 flex-1 break-words text-xs text-danger">{creationError}</p>
                                <IconButton
                                    size="sm"
                                    variant="ghost"
                                    onClick={clearCreationError}
                                    aria-label={t("wizard.error.closeError")}
                                >
                                    <X className="h-3.5 w-3.5" />
                                </IconButton>
                            </div>
                        )}
                    </div>
                </div>

                <WizardNavigation
                    steps={steps}
                    currentStep={currentStep}
                    flow={flow}
                    canProceed={proceedable}
                    isBusy={busy}
                    onPrevStep={prevStep}
                    onNextStep={nextStep}
                    onFinish={handleFinish}
                    onCancel={cancel}
                    blockedHint={blockedHint}
                />
                <ConfirmModal
                    isOpen={confirmingCancel}
                    onClose={() => setConfirmingCancel(false)}
                    onConfirm={() => window.close()}
                    variant="primary"
                    title={t("wizard.cancelConfirm.title")}
                    message={t("wizard.cancelConfirm.message")}
                    confirmText={t("wizard.cancelConfirm.confirm")}
                />
            </div>
        </AppLayout>
    );
}

export default ProjectWizardApp;
