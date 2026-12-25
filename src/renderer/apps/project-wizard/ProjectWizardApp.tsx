import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, X } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { AppLayout } from "@/lib/components/layout";
import { Button, IconButton } from "@/lib/components/elements";
import { ConfirmModal } from "@/lib/components/elements/Modal";
import { WizardNavigation, WizardSteps } from "./components";
import { TutorialOverlay } from "@/lib/tutorial/TutorialOverlay";
import { clearTutorialSession, readTutorialSession, setTutorialSession } from "@/lib/tutorial/session";
import { TUTORIAL_TEMPLATE_ID, tutorialChapterOrdinal } from "@shared/constants/tutorial";
import { stageSizeForTemplate } from "./stageSizeChoice";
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

const TUTORIAL_CREATE_STEPS: readonly WizardStep[] = ["origin", "project", "stage", "review"];

/**
 * Main Project Wizard Application Component
 */
export function ProjectWizardApp() {
    const { t, locale } = useTranslation();
    const templates = useProjectTemplates();
    const [activeTutorialRunId, setActiveTutorialRunId] = useState<string | null>(null);
    const tutorialActive = activeTutorialRunId !== null;
    const preserveTutorialSessionRef = useRef(false);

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
        tutorialRunId,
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
    } = useProjectWizard(tutorialActive);

    // A tour wizard is opened with the run id it belongs to, rather than merely looking at global
    // state: a normal wizard opened while a tour is active elsewhere must not join it. The launcher
    // writes `launcher` first so its spotlight can point at Add Project; by the time this window is
    // on screen the session is usually already advanced to `wizard`.
    useEffect(() => {
        if (!tutorialRunId) {
            return;
        }
        let alive = true;
        void readTutorialSession().then(session => {
            if (!alive || !session || session.id !== tutorialRunId) return;
            if (session.phase !== "launcher" && session.phase !== "wizard") return;
            setActiveTutorialRunId(tutorialRunId);
            if (session.phase === "launcher") {
                void setTutorialSession({ ...session, phase: "wizard" }).catch(error => {
                    console.error("[Tutorial] Could not advance the tutorial session:", error);
                });
            }
        });
        return () => {
            alive = false;
        };
    }, [tutorialRunId]);

    // Closing the wizard without finishing the tutorial drops its own run. When the project is
    // being created, the session is deliberately kept for the opener to hand to the workspace.
    useEffect(() => {
        if (!activeTutorialRunId) return;
        const runId = activeTutorialRunId;
        const onBeforeUnload = () => {
            if (!preserveTutorialSessionRef.current) {
                void clearTutorialSession(runId);
            }
        };
        window.addEventListener("beforeunload", onBeforeUnload);
        return () => window.removeEventListener("beforeunload", onBeforeUnload);
    }, [activeTutorialRunId]);

    // The tour teaches the bundled skeleton template, with every part kept. Re-assert the fixed
    // choice whenever the tutorial is active - including after returning to the origin page - so
    // the list can be shown (and spotlit) without becoming editable.
    useEffect(() => {
        if (!tutorialActive) return;
        const skeleton = templates.find(template => template.id === TUTORIAL_TEMPLATE_ID);
        if (!skeleton) return;
        const contentTemplateId = skeleton.contentTemplateId ?? TUTORIAL_TEMPLATE_ID;
        const resolution = stageSizeForTemplate(projectData.resolution, skeleton.stageSizes);
        if (
            projectData.template === skeleton.id &&
            projectData.contentTemplateId === contentTemplateId &&
            projectData.leaveOutParts.length === 0 &&
            projectData.versionControl === "lore" &&
            projectData.resolution === resolution
        ) {
            return;
        }
        updateProjectData({
            template: skeleton.id,
            contentTemplateId,
            leaveOutParts: [],
            versionControl: "lore",
            resolution,
        });
    }, [
        tutorialActive,
        templates,
        projectData.template,
        projectData.contentTemplateId,
        projectData.leaveOutParts,
        projectData.versionControl,
        projectData.resolution,
        updateProjectData,
    ]);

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
    const exitTutorial = () => {
        const runId = activeTutorialRunId;
        preserveTutorialSessionRef.current = false;
        setActiveTutorialRunId(null);
        if (runId) {
            void clearTutorialSession(runId);
        }
    };

    const handleCreateProject = async () => {
        const preserveOnSuccess = tutorialActive && flow === "create" && currentStep === "review";
        if (preserveOnSuccess) {
            preserveTutorialSessionRef.current = true;
        }
        const result = await createProject();
        if (
            tutorialActive
            && result.success
            && result.versionControlError !== undefined
            && result.open
        ) {
            // Version control is only the preferred restore path for the tour. If the host could
            // not initialise it, keep the tutorial session and let the workspace restore from its
            // local snapshots instead of ending the tour at project creation.
            preserveTutorialSessionRef.current = true;
            result.open();
            return;
        }
        if (!result.success || result.versionControlError !== undefined) {
            preserveTutorialSessionRef.current = false;
            // Let the author see and act on the error in the wizard's own UI rather than under
            // the scrim, where the warning button and message would be dimmed and blocked.
            if (tutorialActive) {
                exitTutorial();
            }
        }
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
            preserveTutorialSessionRef.current = tutorialActive;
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
    const tutorialStepIndex = TUTORIAL_CREATE_STEPS.indexOf(currentStep);
    const wizardTutorialVisible = tutorialActive && flow === "create" && tutorialStepIndex >= 0;
    const tutorialContent = currentStep === "origin"
        ? {
            title: t("tutorial.wizard.template.title"),
            description: t("tutorial.wizard.template.description"),
            target: templates.some(template => template.id === TUTORIAL_TEMPLATE_ID)
                ? `[data-template-id="${TUTORIAL_TEMPLATE_ID}"]`
                : '[data-tour="wizard-template"]',
        }
        : currentStep === "project"
            ? {
                title: t("tutorial.wizard.project.title"),
                description: t("tutorial.wizard.project.description"),
                target: '[data-tour="wizard-project"]',
            }
            : currentStep === "stage"
                ? {
                    title: t("tutorial.wizard.stage.title"),
                    description: t("tutorial.wizard.stage.description"),
                    target: '[data-tour="wizard-stage"]',
                }
                : {
                    title: t("tutorial.wizard.review.title"),
                    description: t("tutorial.wizard.review.description"),
                    target: '[data-tour="wizard-review"]',
                };
    const tutorialNextLabel = currentStep === "review"
        ? (busy ? t("tutorial.wizard.waiting") : t("wizard.nav.createProject"))
        : undefined;
    const handleTutorialNext = () => {
        if (tutorialStepIndex >= TUTORIAL_CREATE_STEPS.length - 1) {
            handleFinish();
            return;
        }
        void nextStep();
    };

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
                        tutorialActive={tutorialActive}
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
                        tutorialActive={tutorialActive}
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
                                <Button
                                    size="sm"
                                    variant="primary"
                                    onClick={() => {
                                        preserveTutorialSessionRef.current = tutorialActive;
                                        versionControlWarning.open();
                                    }}
                                >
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
                <TutorialOverlay
                    open={wizardTutorialVisible}
                    currentStep={Math.max(0, tutorialStepIndex)}
                    totalSteps={TUTORIAL_CREATE_STEPS.length}
                    chapterLabel={t("tutorial.chapterProgress", {
                        current: tutorialChapterOrdinal(1, locale),
                        name: t("tutorial.chapters.creatingProject"),
                    })}
                    title={tutorialContent.title}
                    description={tutorialContent.description}
                    targetSelector={tutorialContent.target}
                    onBack={prevStep}
                    onNext={handleTutorialNext}
                    onExit={exitTutorial}
                    nextLabel={tutorialNextLabel}
                    nextDisabled={!proceedable}
                    busy={busy}
                />
            </div>
        </AppLayout>
    );
}

export default ProjectWizardApp;
