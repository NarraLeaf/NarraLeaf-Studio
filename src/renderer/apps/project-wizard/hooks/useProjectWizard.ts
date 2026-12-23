import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { getInterface } from "@/lib/app/bridge";
import { translate, useTranslation } from "@/lib/i18n";
import { useGlobalSetting } from "@/lib/settings/useGlobalSetting";
import { parseVcsRemoteUrl } from "@shared/types/vcs";
import { WindowAppType } from "@shared/types/window";
import { CloneFailure, CloneStatus, ImportFailure, ImportStatus, ProjectData, ProjectFlow, PublishTarget, WizardStep, ValidationErrors, DirectoryValidationResult } from "../types";
import { defaultProjectData, WIZARD_FLOW_STEPS } from "../constants";
import { ValidationService } from "../services/validationService";
import { DirectoryService } from "../services/directoryService";
import { ProjectService } from "../services/projectService";
import { CloneService } from "../services/cloneService";
import { ImportService } from "../services/importService";
import { dirname, join } from "@shared/utils/path";
import { appIdCollisionKey } from "@shared/project/appIdSuggestion";
import { TUTORIAL_TEMPLATE_ID } from "@shared/constants/tutorial";

/** A project on this machine, as far as its app ID goes - what `listLocalAppIds` answers. */
type LocalAppId = { appId: string; key: string; projectName: string };

/**
 * The page that owns the destination-folder field, in either flow.
 *
 * The location checks - required, exists, is a directory, is empty - are the same checks for a
 * project about to be written and a project about to be copied in, so they are shared. What is
 * not shared is which page they belong to, and that has to be asked rather than hard-coded, or
 * the clone flow gets a Next button gated on errors from a page it never visits.
 */
function ownsLocation(step: WizardStep): boolean {
    return step === "project" || step === "source" || step === "import";
}

/** `My Game.nlspkg` -> `My Game`, which is the folder name an author would have typed. */
function packageBaseName(packagePath: string): string {
    const fileName = packagePath.split(/[\\/]/).pop() ?? "";
    return fileName.replace(/\.[^.]+$/, "").trim();
}

/**
 * Keep the guided tour on the bundled skeleton project with every part kept and version control
 * enabled. The other fields remain the author's to fill in.
 */
function lockTutorialProjectData(data: ProjectData): ProjectData {
    if (
        data.template === TUTORIAL_TEMPLATE_ID &&
        data.contentTemplateId === TUTORIAL_TEMPLATE_ID &&
        data.leaveOutParts.length === 0 &&
        data.versionControl === "lore"
    ) {
        return data;
    }
    return {
        ...data,
        template: TUTORIAL_TEMPLATE_ID,
        contentTemplateId: TUTORIAL_TEMPLATE_ID,
        leaveOutParts: [],
        versionControl: "lore",
    };
}

/**
 * Custom hook for managing project wizard state and logic
 */
export function useProjectWizard(tutorialActive = false) {
    const { locale } = useTranslation();
    const [currentStep, setCurrentStep] = useState<WizardStep>("origin");
    const [appIdManuallyEdited, setAppIdManuallyEdited] = useState(false);
    const [platformInfo, setPlatformInfo] = useState<any>(null);
    const [defaultLocation, setDefaultLocation] = useState<string>("");
    const [validationErrors, setValidationErrors] = useState<ValidationErrors>({});
    const [directoryValidation, setDirectoryValidation] = useState<DirectoryValidationResult | null>(null);
    const [isValidatingDirectory, setIsValidatingDirectory] = useState(false);
    const [isSelectingDirectory, setIsSelectingDirectory] = useState(false);
    const [isSelectingPackage, setIsSelectingPackage] = useState(false);
    const [locationInputDirty, setLocationInputDirty] = useState(false);
    const [locationInputFocused, setLocationInputFocused] = useState(false);
    const [isCreatingProject, setIsCreatingProject] = useState(false);
    const [creationError, setCreationError] = useState<string | null>(null);
    // The project was written but its repository was not: the window stays to say so.
    const [versionControlWarning, setVersionControlWarning] = useState<{ error: string; open: () => void } | null>(null);
    const [locationManuallyEdited, setLocationManuallyEdited] = useState(false);
    const [cloneStatus, setCloneStatus] = useState<CloneStatus>("idle");
    const [cloneFailure, setCloneFailure] = useState<CloneFailure | null>(null);
    const [importStatus, setImportStatus] = useState<ImportStatus>("idle");
    const [importFailure, setImportFailure] = useState<ImportFailure | null>(null);
    /**
     * The server this project is being made for, when the wizard was opened from one.
     *
     * Read once off the window's props and never written here. Nothing in this hook sends
     * anything: what it changes is what the wizard asks - the origin is answered, version
     * control is answered, and the review page has a server to name.
     */
    const [publishTo, setPublishTo] = useState<PublishTarget | null>(null);
    const [tutorialRunId, setTutorialRunId] = useState<string | null>(null);
    /**
     * Whether the address on screen is still the one this window was handed.
     *
     * The picker above the address field exists for the author who came here with nothing:
     * it turns "paste a repository address" into "choose one off a server". Somebody who
     * arrived by choosing a project has already used it, and showing it again offers the
     * choice they just made as though it had not been made.
     */
    const [addressGiven, setAddressGiven] = useState(false);
    /** What the project this window was handed is called, while it is still the one being cloned. */
    const [givenTitle, setGivenTitle] = useState<string | null>(null);

    const [projectData, setProjectData] = useState<ProjectData>(defaultProjectData);
    const tutorialActiveRef = useRef(tutorialActive);
    tutorialActiveRef.current = tutorialActive;

    /**
     * Which of the three wizards the author is in.
     *
     * State of its own rather than derived from the chosen template, which is what it used to be:
     * the first page now asks the two questions separately, and a template belongs only to the
     * flow that makes one here.
     */
    const [flow, setFlowState] = useState<ProjectFlow>("create");
    const steps = WIZARD_FLOW_STEPS[flow];
    const setFlow = useCallback((nextFlow: ProjectFlow) => {
        if (tutorialActiveRef.current && nextFlow !== "create") {
            return;
        }
        setFlowState(nextFlow);
    }, []);

    // A tutorial window always runs the create flow on the skeleton project, even if a stale window
    // prop or an earlier render got another answer in first. Keeping the navigation state in the
    // dependencies also repairs an async prop handler that landed after the tutorial became active.
    useEffect(() => {
        if (!tutorialActive) {
            return;
        }
        setFlowState("create");
        setCurrentStep(current => WIZARD_FLOW_STEPS.create.includes(current) ? current : "origin");
        setProjectData(prev => lockTutorialProjectData(prev));
    }, [
        tutorialActive,
        flow,
        currentStep,
        projectData.template,
        projectData.contentTemplateId,
        projectData.leaveOutParts,
        projectData.versionControl,
    ]);

    /**
     * The story is written in the language the author is reading this in, until they say otherwise.
     *
     * Only ever fills a blank: switching the Studio language later must not overwrite a language
     * they picked for the game, which is a different question that happens to have the same answer
     * most of the time.
     */
    useEffect(() => {
        setProjectData(prev => (prev.sourceLocale ? prev : { ...prev, sourceLocale: locale }));
    }, [locale]);

    /**
     * And the author line this installation was set up with (`project.defaultAuthor`).
     *
     * Same "only ever fills a blank" rule as the language above, for the same reason: it is a
     * starting point offered to a new project, not a value Studio keeps re-asserting. Somebody who
     * clears the field, or types a different name for this one project, has answered the question.
     */
    const defaultAuthor = useGlobalSetting("project.defaultAuthor", stored => (typeof stored === "string" ? stored : ""));
    useEffect(() => {
        if (!defaultAuthor) {
            return;
        }
        setProjectData(prev => (prev.author ? prev : { ...prev, author: defaultAuthor }));
    }, [defaultAuthor]);

    /** The server and repository name the address names, or null while it is not an address yet. */
    const remote = useMemo(() => parseVcsRemoteUrl(projectData.remoteUrl), [projectData.remoteUrl]);

    /**
     * Open on whatever this window was handed, when it was handed something.
     *
     * Two things can arrive that way, and both mean the first page has already been answered:
     *
     *  - a `.nlspkg` Studio was pointed at from outside - a double-click in the file manager, a
     *    second launch handing one to the running instance - and there is exactly one thing to
     *    do with a package, so the wizard starts on the import page with it chosen;
     *  - a repository the author picked off a server's list in the launcher, or made there a
     *    moment ago, which starts the clone flow on its source page with the address filled in.
     *
     * Both arrive on the window's props, set by the main process before the window loaded;
     * nothing here resolves either. Runs once - a window is handed these when it is built or
     * never, and re-running would drag an author who pressed Back straight forward again.
     */
    useEffect(() => {
        let alive = true;
        void (async () => {
            try {
                const props = await getInterface().getWindowProps<WindowAppType.ProjectWizard>();
                if (!alive || !props.success) {
                    return;
                }
                setTutorialRunId(typeof props.data?.tutorialRunId === "string" ? props.data.tutorialRunId : null);
                const packagePath = props.data?.packagePath;
                if (packagePath) {
                    setFlow("import");
                    setCurrentStep("import");
                    setProjectData(prev => ({ ...prev, packagePath }));
                    return;
                }
                const remoteUrl = props.data?.remoteUrl;
                if (remoteUrl) {
                    setFlow("clone");
                    // The source page, not the last one: where the copy lands is still the
                    // author's to choose, and it is chosen through the native picker there.
                    setCurrentStep("source");
                    setAddressGiven(true);
                    setGivenTitle(props.data?.remoteTitle ?? null);
                    setProjectData(prev => ({ ...prev, remoteUrl }));
                    return;
                }
                const target = props.data?.publishTo;
                if (target) {
                    // The create flow, on its first page. That page is where the template is
                    // picked, so it is not skipped - only the column of origins on it is, and
                    // that is `OriginStep`'s business. Version control is settled here rather
                    // than offered: a project with no repository has nothing to send.
                    setFlow("create");
                    setPublishTo(target);
                    setProjectData(prev => ({ ...prev, versionControl: "lore" }));
                }
            } catch {
                // A wizard that cannot say how it was opened is still a wizard: it opens on its
                // first page, which is where every other way in starts.
            }
        })();
        return () => {
            alive = false;
        };
    }, []);

    // Fetch the appropriate default directory for the user's platform
    useEffect(() => {
        const fetchDefaultDirectory = async () => {
            const result = await DirectoryService.getDefaultProjectDirectory();
            if (result.success && result.data?.dir) {
                setDefaultLocation(result.data.dir);
            } else {
                // Left empty: the location is then the author's to pick with Browse.
                setDefaultLocation("");
            }
        };

        fetchDefaultDirectory();
    }, []);

    /**
     * Keep the location field pointed somewhere sensible for the flow the author is in, and check
     * it without waiting for a blur that may never come.
     *
     * **The default folder is a container of projects, and a project never goes directly in it.**
     * It has to be empty to be written into, so on the second project ever it is not - which is
     * exactly what the create flow used to suggest, landing every author after their first on a
     * page whose destination field was already refusing before they had touched it. And on the
     * first, the project WAS the container. So both flows suggest a new subfolder of it: named
     * after the app id for a project being created, and after the repository for one being copied
     * down, which is the same name the server knows it by.
     *
     * Until there is a name to derive one from there is nothing to suggest, and the field holds
     * the bare container unvalidated rather than a path that would be refused - the author cannot
     * leave this page without a name anyway, so that state is never one they can act on.
     *
     * Validated here rather than on blur, because in the clone flow nobody necessarily ever
     * focuses this field - and an occupied folder has to be said on this page, not by the backend
     * after the button on the last page has started a transfer.
     *
     * **Everything stops the moment the author edits the field themselves.** Past that point the
     * path is theirs; moving one that somebody has edited is worse than leaving a stale
     * suggestion, and it is how switching flows would silently discard a chosen folder.
     */
    useEffect(() => {
        if (locationManuallyEdited || !defaultLocation) {
            return;
        }

        // Each flow names the new subfolder after the only thing it knows the project by at this
        // point: the app id being typed, the repository on the server, or the package file itself
        // (which export named after the project, so it is the project's name in all but the rare
        // case where somebody renamed the file).
        const folderName = flow === "clone"
            ? remote?.name
            : flow === "import"
                ? packageBaseName(projectData.packagePath)
                : projectData.appId.trim();
        const suggested = folderName
            ? join(defaultLocation, folderName)
            : (flow === "create" ? defaultLocation : "");

        setProjectData(prev => (prev.location === suggested ? prev : { ...prev, location: suggested }));
        setValidationErrors(prev => ({ ...prev, location: undefined, directory: undefined }));
        setDirectoryValidation(null);
        setLocationInputDirty(false);

        if (!folderName) {
            return;
        }
        // Debounced: the suggestion changes on every keystroke of the project name or the
        // repository name, and a mid-word path is not worth an IPC round trip.
        const timer = setTimeout(() => void validateProjectDirectory(suggested), 200);
        return () => clearTimeout(timer);
    }, [flow, remote, defaultLocation, locationManuallyEdited, projectData.appId, projectData.packagePath]);

    /**
     * Update project name and auto-generate app ID if not manually edited
     */
    const updateProjectName = useCallback((name: string) => {
        setProjectData(prevData => ({ ...prevData, name }));
    }, []);

    /**
     * The app IDs the projects on this machine use - the ones Studio knows, the projects folder, and
     * the folder this one is going into.
     *
     * Asked again when the destination moves to another folder: a folder the author picked can hold
     * projects Studio has never opened, a copied one most of all. Until the first answer the list is
     * empty, which suggests as before and refuses nothing.
     */
    const [localAppIds, setLocalAppIds] = useState<readonly LocalAppId[]>([]);
    const destinationFolders = useMemo(() => {
        const location = projectData.location.trim();
        return location ? [location, dirname(location)] : [];
    }, [projectData.location]);
    const destinationKey = destinationFolders.join("\n");
    useEffect(() => {
        if (flow !== "create") {
            return;
        }
        let alive = true;
        const timer = setTimeout(() => {
            void getInterface().listLocalAppIds(destinationFolders)
                .then(result => {
                    if (alive && result.success) {
                        setLocalAppIds(result.data.projects);
                    }
                })
                .catch(() => undefined);
        }, 300);
        return () => {
            alive = false;
            clearTimeout(timer);
        };
        // Keyed by the folders' text: the array is rebuilt on every location keystroke.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [flow, destinationKey]);

    const takenKeys = useMemo(() => new Map(localAppIds.map(entry => [entry.key, entry.projectName] as const)), [localAppIds]);

    /**
     * Until the author types one, the ID follows the name and the author line, and steps around every
     * ID a project on this machine already has. The ID cannot change once the project exists, so this
     * is where two games are kept from sharing one.
     */
    useEffect(() => {
        if (appIdManuallyEdited) {
            return;
        }
        setProjectData(prev => {
            const appId = ValidationService.suggestAppId({
                name: prev.name,
                author: prev.author,
                locale,
                isTaken: candidate => takenKeys.has(appIdCollisionKey(candidate, prev.name)),
            });
            return prev.appId === appId ? prev : { ...prev, appId };
        });
    }, [appIdManuallyEdited, locale, projectData.name, projectData.author, takenKeys]);

    /** The project already using the ID in the field, by name, or null when none does. */
    const appIdTakenBy = useMemo(() => {
        const appId = projectData.appId.trim();
        if (!appId || !ValidationService.validateAppId(appId)) {
            return null;
        }
        return takenKeys.get(appIdCollisionKey(appId, projectData.name)) ?? null;
    }, [projectData.appId, projectData.name, takenKeys]);

    /**
     * Update app ID and mark as manually edited
     */
    const updateAppId = useCallback((appId: string) => {
        setProjectData(prevData => ({ ...prevData, appId }));
        setAppIdManuallyEdited(true);
    }, []);

    /**
     * Update project data
     */
    const updateProjectData = useCallback((updates: Partial<ProjectData>) => {
        setProjectData(prevData => {
            const nextData = { ...prevData, ...updates };
            return tutorialActiveRef.current ? lockTutorialProjectData(nextData) : nextData;
        });

        // If location changed, mark input as dirty (will be validated on blur)
        if (updates.location) {
            setLocationInputDirty(true);
            // Clear any existing validation errors for location until blur validation
            setValidationErrors(prev => ({
                ...prev,
                location: undefined,
                directory: undefined
            }));
        }
    }, []);

    /**
     * Validate project directory
     */
    const validateProjectDirectory = useCallback(async (path: string) => {
        // Clear previous validation errors
        setValidationErrors(prev => ({
            ...prev,
            location: undefined,
            directory: undefined
        }));
        setDirectoryValidation(null);

        setIsValidatingDirectory(true);
        try {
            const result = await ValidationService.validateProjectDirectory(path, platformInfo);

            setValidationErrors(result.errors);
            if (result.data) {
                setDirectoryValidation(result.data);
            }
            return !result.errors.location && !result.errors.directory;
        } catch (error) {
            setValidationErrors(prev => ({
                ...prev,
                directory: translate("wizard.validation.failedToValidate")
            }));
            return false;
        } finally {
            setIsValidatingDirectory(false);
        }
    }, [platformInfo]);

    /**
     * Handle location change
     */
    const handleLocationChange = useCallback((value: string) => {
        // Marks the field as the author's from here on, which is what stops the clone flow's
        // address-derived suggestion from moving it out from under them on the next keystroke.
        setLocationManuallyEdited(true);
        updateProjectData({ location: value });
    }, [updateProjectData]);

    /**
     * Handle the server address a clone comes from.
     *
     * Nothing is validated in here on purpose: an address is invalid for most of the time it is
     * being typed, and saying so at every keystroke is noise. The Source page shows what it parses
     * to once it parses, and the Next button is what refuses one that never does.
     */
    const updateRemoteUrl = useCallback((remoteUrl: string) => {
        setProjectData(prevData => ({ ...prevData, remoteUrl }));
        // A new address is a new attempt; the last one's verdict no longer describes anything.
        setCloneFailure(null);
        // Changing it is the author saying the project they were handed is not the one they
        // meant, so the list of projects to choose from comes back.
        setAddressGiven(false);
        setGivenTitle(null);
    }, []);

    /**
     * Handle location blur
     */
    const handleLocationBlur = useCallback(async (): Promise<boolean> => {
        setLocationInputFocused(false);
        const error = ValidationService.validateLocation(projectData.location || "");
        setValidationErrors(prev => ({
            ...prev,
            location: error
        }));
        let valid = !error;
        if (!error && projectData.location) {
            valid = await validateProjectDirectory(projectData.location);
        }
        setLocationInputDirty(false);
        return valid;
    }, [projectData.location, validateProjectDirectory]);

    /**
     * Handle location focus
     */
    const handleLocationFocus = useCallback(() => {
        setLocationInputFocused(true);
    }, []);

    /**
     * Handle directory selection
     */
    const handleSelectDirectory = useCallback(async () => {
        setIsSelectingDirectory(true);
        // Picking a folder is editing the field. Without this the clone flow's address-derived
        // suggestion would overwrite the folder the author just walked a dialog to choose.
        setLocationManuallyEdited(true);
        try {
            const result = await DirectoryService.selectProjectDirectory();
            if (result.success && result.data?.dest) {
                let selectedPath = result.data.dest;

                // Clear validation errors when a directory is selected
                setValidationErrors(prev => ({
                    ...prev,
                    location: undefined,
                    directory: undefined
                }));
                setDirectoryValidation(null);
                setLocationInputDirty(false);
                setLocationInputFocused(false);

                // Validate the selected directory first
                const validationResult = await ValidationService.validateProjectDirectory(selectedPath, platformInfo);

                // A folder that already holds something gets a subfolder rather than a refusal,
                // named the same way the automatic suggestion above names one.
                const subfolder = flow === "clone"
                    ? remote?.name
                    : flow === "import"
                        ? packageBaseName(projectData.packagePath)
                        : projectData.appId;

                // If directory is not empty and a subfolder name exists, append it to the path
                if (validationResult.data && !validationResult.data.isEmpty && subfolder) {
                    selectedPath = join(selectedPath, subfolder);
                    // Update location with the new path that includes the subfolder
                    updateProjectData({ location: selectedPath });
                    // Validate the new path
                    await validateProjectDirectory(selectedPath);
                    // Reset input state after validation completes
                    setLocationInputDirty(false);
                    setLocationInputFocused(false);
                } else {
                    // Directory is empty or there is no subfolder name, use original path
                    updateProjectData({ location: selectedPath });
                    // Set validation result
                    if (validationResult.data) {
                        setDirectoryValidation(validationResult.data);
                    }
                    setValidationErrors(validationResult.errors);
                    // Reset input state after validation completes
                    setLocationInputDirty(false);
                    setLocationInputFocused(false);
                }
            }
        } catch (error) {
            console.error("Failed to select directory:", error);
            setValidationErrors(prev => ({ ...prev, location: translate("wizard.validation.selectFailed") }));
        } finally {
            setIsSelectingDirectory(false);
        }
    }, [updateProjectData, validateProjectDirectory, projectData.appId, projectData.packagePath, platformInfo, flow, remote]);

    /**
     * Move to an adjacent page of whichever flow the author is in.
     *
     * The page list is the flow's, not a constant: the clone flow skips Details and Settings
     * entirely, so walking a fixed four-step array would step onto pages that ask a project on a
     * server questions it has already answered.
     */
    const goToAdjacentStep = useCallback((offset: -1 | 1) => {
        const currentIndex = steps.indexOf(currentStep);
        const target = steps[currentIndex + offset];
        if (currentIndex < 0 || !target) {
            return;
        }
        setCurrentStep(target);
        // Back at the question this window came with answered: it is being asked again.
        if (target === "origin") setAddressGiven(false);
        // Clear location validation errors when leaving the page that owns the location field
        if (ownsLocation(currentStep) && !ownsLocation(target)) {
            setValidationErrors(prev => ({
                ...prev,
                location: undefined,
                directory: undefined
            }));
            setLocationInputDirty(false);
            setLocationInputFocused(false);
        }
    }, [currentStep, steps]);

    /**
     * Navigate to next step
     */
    const nextStep = useCallback(async () => {
        // A location typed and not yet checked is checked here, on the press, rather than the
        // button staying grey until the box lost focus: that made the author click somewhere else
        // first, with nothing on screen saying so.
        if (ownsLocation(currentStep) && locationInputDirty) {
            const valid = await handleLocationBlur();
            if (!valid) {
                return;
            }
        }
        goToAdjacentStep(1);
    }, [currentStep, goToAdjacentStep, handleLocationBlur, locationInputDirty]);

    /**
     * Navigate to previous step
     */
    const prevStep = useCallback(() => goToAdjacentStep(-1), [goToAdjacentStep]);

    /**
     * Back to a page already passed, from the step rail. Only backwards: the pages ahead are gated
     * by the ones before them, and going back never invalidates what was answered there.
     */
    const goBackTo = useCallback((target: WizardStep) => {
        const currentIndex = steps.indexOf(currentStep);
        const targetIndex = steps.indexOf(target);
        if (targetIndex < 0 || targetIndex >= currentIndex) {
            return;
        }
        setCurrentStep(target);
        if (target === "origin") setAddressGiven(false);
        if (ownsLocation(currentStep) && !ownsLocation(target)) {
            setValidationErrors(prev => ({ ...prev, location: undefined, directory: undefined }));
            setLocationInputDirty(false);
            setLocationInputFocused(false);
        }
    }, [currentStep, steps]);

    /**
     * Check if current step is valid
     */
    const isStepValid = useCallback(() => {
        return ValidationService.isStepValid(currentStep, projectData, flow);
    }, [currentStep, projectData, flow]);

    /**
     * Check if can proceed to next step
     */
    const canProceed = useCallback(() => {
        // Only check location validation errors on the page that owns the location field. A location
        // typed and not yet checked does not hold the button: `nextStep` checks it on the press.
        const locationValid = !ownsLocation(currentStep) ||
            (!validationErrors.location && !validationErrors.directory);

        // An ID another project here uses is refused on the page that has the field and on the page
        // with the button that writes, which is reachable by walking back and forth.
        const appIdFree = flow !== "create" || (currentStep !== "project" && currentStep !== "review") || appIdTakenBy === null;

        return isStepValid() && locationValid && appIdFree;
    }, [isStepValid, validationErrors, currentStep, flow, appIdTakenBy]);

    /**
     * Create project
     */
    const createProject = useCallback(async (): Promise<{
        success: boolean;
        error?: string;
        versionControlError?: string;
        open?: () => void;
    }> => {
        const projectToCreate = tutorialActiveRef.current
            ? lockTutorialProjectData(projectData)
            : projectData;
        const validation = ProjectService.validateProjectData(projectToCreate);
        if (!validation.isValid) {
            // Joined in the language's own way: a Chinese list is not separated by an English comma.
            const error = validation.errors.join(translate("wizard.error.listSeparator"));
            setCreationError(error);
            return { success: false, error };
        }

        setIsCreatingProject(true);
        setCreationError(null);
        try {
            const result = await ProjectService.createProject(projectToCreate);
            if (!result.success) {
                setCreationError(result.error || translate("wizard.validation.createFailed"));
            } else if (result.versionControlError !== undefined && result.open) {
                setVersionControlWarning({ error: result.versionControlError, open: result.open });
            }
            return result;
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            setCreationError(errorMessage);
            return { success: false, error: errorMessage };
        } finally {
            setIsCreatingProject(false);
        }
    }, [projectData]);

    /**
     * Copy the project down from its server, and only then hand it on.
     *
     * **The window closes on a verified project and on nothing else.** `closeWith` is what tells
     * the launcher to open what is at that path, so reporting a clone that brought down something
     * Studio cannot read would move the failure to a window that has no idea where the folder came
     * from and no way back to the address that produced it. A bad verdict keeps the author here,
     * on the page that still holds both.
     *
     * Failures are held in state rather than thrown: this is the last page, and there is nowhere
     * for the author to go except to correct the address or the folder and press it again.
     */
    const cloneProject = useCallback(async (): Promise<void> => {
        setCloneFailure(null);
        setCloneStatus("cloning");
        try {
            const outcome = await CloneService.cloneProject(projectData.remoteUrl, projectData.location);
            if (outcome.status === "failed") {
                setCloneFailure({ kind: "failed", message: outcome.error });
                return;
            }
            if (outcome.status === "notAProject") {
                setCloneFailure({ kind: "notAProject", destination: outcome.root });
                return;
            }
            getInterface().window.closeWith<WindowAppType.ProjectWizard>({
                created: true,
                projectPath: outcome.root,
            });
        } finally {
            setCloneStatus("idle");
        }
    }, [projectData.remoteUrl, projectData.location]);

    /**
     * Unpack a project from a package, and only then hand it on.
     *
     * Same contract as {@link cloneProject}: the window closes on a verified project and on
     * nothing else. Cancelling is silent - backing out of a file dialog is not an error, and a
     * red panel for someone who changed their mind is worse than saying nothing.
     */
    const importProject = useCallback(async (): Promise<void> => {
        setImportFailure(null);
        setImportStatus("unpacking");
        try {
            const outcome = await ImportService.importProject(projectData.packagePath, projectData.location);
            if (outcome.status === "failed") {
                setImportFailure({ kind: "failed", message: outcome.error, leftBehind: outcome.leftBehind });
                // The attempt may have changed what the folder holds - created it and taken it away
                // again, or left part of itself in it - so the field says what is there now.
                void validateProjectDirectory(projectData.location);
                return;
            }
            if (outcome.status === "notAProject") {
                setImportFailure({ kind: "notAProject", destination: outcome.root });
                return;
            }
            getInterface().window.closeWith<WindowAppType.ProjectWizard>({
                created: true,
                projectPath: outcome.root,
            });
        } finally {
            setImportStatus("idle");
        }
    }, [projectData.packagePath, projectData.location, validateProjectDirectory]);

    /**
     * Choose the package, through the native dialog that also grants access to it.
     *
     * A dismissed dialog leaves everything as it was: it is not an error, and clearing a package
     * the author already chose because they opened the picker and thought better of it would be
     * the wrong reading of what they did.
     */
    const selectPackage = useCallback(async (): Promise<void> => {
        setIsSelectingPackage(true);
        try {
            const dest = await ImportService.selectPackage();
            if (!dest) {
                return;
            }
            // A new package is a new import; the last attempt's verdict describes nothing now.
            setImportFailure(null);
            setProjectData(prev => ({ ...prev, packagePath: dest }));
        } finally {
            setIsSelectingPackage(false);
        }
    }, []);

    return {
        // State
        currentStep,
        steps,
        flow,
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
        locationInputDirty,
        locationInputFocused,
        appIdManuallyEdited,
        appIdTakenBy,

        // Actions
        setFlow,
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
        validateProjectDirectory,
        clearCreationError: () => setCreationError(null),

        // Computed
        canProceed,
        isStepValid,
    };
}
