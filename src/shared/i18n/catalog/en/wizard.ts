/**
 * `wizard` - the add-project wizard.
 *
 * Three flows behind one entry point, chosen on the first page:
 * `origin -> project -> stage -> review` writes a new project here,
 * `origin -> import` unpacks one from a `.nlspkg`, and
 * `origin -> source -> clone` copies one down from a version-control server.
 * The `steps.*` entries cover every page of all three, and they are rail labels rather than
 * headings - no page repeats its own name at the top.
 *
 * Titled "Add" rather than "Create": two of the three flows create nothing, they bring in a
 * project somebody else already made.
 *
 * Wording follows `docs/help-system.md` §3a: state what a control does or what a field holds, in
 * as few words as it takes. No page narrates what is about to happen - each one now has the fields
 * that answer for it.
 */
export const wizard = {
    appTitle: "Add Project",
    versionControlFailed: "The project was created, but version control could not be turned on: {error}",
    openCreatedProject: "Open Project",
    cancelConfirm: {
        title: "Discard This Project?",
        message: "What you have filled in will not be kept.",
        confirm: "Discard",
    },
    steps: {
        origin: "Source",
        project: "Project",
        stage: "Stage",
        review: "Review",
        source: "Address",
        clone: "Clone",
        import: "Import",
        // The first page's label for a project being made for a server. The origin is
        // settled by what opened the window, so the column that page is otherwise named
        // after is not on it, and what is left is what the project is made from.
        template: "Template",
    },
    nav: {
        createProject: "Create Project",
        creating: "Creating…",
        cloneProject: "Start Clone",
        cloning: "Cloning…",
        pickTemplate: "Pick a template to continue",
        importProject: "Start Import",
        importing: "Importing…",
    },
    error: {
        closeError: "Close error",
        listSeparator: "; ",
    },
    fields: {
        appId: "App ID",
        author: "Author",
        location: "Location",
        scriptLocale: "Script Language",
        stageSize: "Stage Size",
        version: "Version",
        versionControl: "Version Control",
        website: "Website",
    },
    // The first page's left column: where the project comes from. `next` is what the right column
    // says for the two origins that have no template list, so the page is never blank.
    origin: {
        create: {
            label: "New project",
            description: "Create from a template",
        },
        import: {
            label: "Import .nlspkg",
            description: "Unpack an exported project file",
            next: "The next page asks for the .nlspkg file and where to unpack it.",
        },
        clone: {
            label: "Clone from a server",
            description: "Copy a project held on a NarraLeaf Team server",
            next: "The next page asks for the project address and where to keep the local copy.",
        },
    },
    template: {
        blank: {
            name: "Empty",
            description: "Project structure only",
        },
        // The sample content a template lets the author leave out. The screens always come in; this
        // lists only the parts the template declares.
        parts: {
            label: "Sample content",
            helper: "Unticked parts are left out of the new project. The screens always come in.",
            all: "All",
            none: "No sample content",
        },
    },
    project: {
        name: "Project Name",
        namePlaceholder: "Project name",
        appIdPlaceholder: "App identifier",
        appIdHelper: "Identifies the released game on the player's device. Lowercase letters, digits and hyphens, or a reverse-domain ID such as com.studio.game. Cannot be changed after the project is created.",
        appIdRequired: "App ID is required",
        appIdInUse: "Already used by the project “{name}” on this machine",
        appIdInvalid: "App ID can only contain lowercase letters, numbers and hyphens, with dots only between the parts of a reverse-domain id such as com.studio.game",
        locationPlaceholder: "Project location",
        browseLocation: "Choose folder",
        validatingDirectory: "Checking the folder…",
        directoryWillBeCreated: "This folder is created together with the project",
        versionControlLoreHint: "A version history is created inside the project folder, recording the project as its first version. The project can be sent to a Team server afterwards.",
        versionControlLore: "Version history (NarraLeaf Team)",
        versionControlUnavailablePlatform: "Version control is not available on this machine. The project is created without it.",
        versionControlUnavailableInstallation: "Version control is not available in this Studio build. The project is created without it.",
        moreDetails: "More details",
        versionHelper: "A build cannot start without one.",
        authorPlaceholder: "Name, email or organization",
        descriptionPlaceholder: "Project description",
    },
    stage: {
        sizePlaceholder: "Select stage size",
        custom: "Custom…",
        customInvalid: "Width and height must be whole numbers between {min} and {max}.",
        width: "Width",
        height: "Height",
        // The one consequence of this choice that is not visible in the numbers.
        orientationLandscape: "Mobile builds lock to landscape.",
        orientationPortrait: "Mobile builds lock to portrait.",
        scriptLocaleHelper: "The language the story is written in. Translations are added in the localization panel.",
    },
    // The import flow's only page: two pickers and the button that unpacks.
    import: {
        packageLabel: ".nlspkg file",
        packagePlaceholder: "No file selected",
        choosePackage: "Choose File",
        locationPlaceholder: "No folder selected",
        chooseFolder: "Choose Folder",
        working: "Unpacking…",
        error: {
            failedTitle: "Import failed",
            generic: "The file could not be unpacked.",
            notAProjectTitle: "This is not a NarraLeaf Studio project",
            notAProject: "Unpacking finished, but the result holds no Studio project file. The unpacked contents are in {path}",
            // Why an unpack failed, from the code the main process answered with. The package and
            // the folder are the two things on the page, so each sentence is about one of them.
            notAPackage: "The file is not a NarraLeaf Studio project package.",
            newerVersion: "The package was made by a newer version of NarraLeaf Studio. Update Studio to import it.",
            damaged: "The package is damaged or incomplete.",
            packageMissing: "The package file no longer exists.",
            packageUnreadable: "Studio is not allowed to read the package file.",
            folderProtected: "The chosen folder is inside Studio's own storage. Choose another folder.",
            diskFull: "The disk is full.",
            // Under the reason, when the folder still holds part of what the failed attempt wrote.
            leftBehind: "Part of the unpacked contents could not be removed from the folder. Empty the folder before trying again.",
        },
    },
    // The clone flow's first page. Deliberately short: everything else about the project is
    // already recorded on the server.
    source: {
        addressLabel: "Project address",
        addressHint: "This address comes from the person who set up the project.",
        // Names what is missing rather than saying "invalid": the mistake this catches is almost
        // always an address with the server but not the project name on the end.
        addressInvalid: "A project address needs the project's name on the end, like lore://studio.example.lan:41337/my-game",
        parsedServer: "Server",
        // Choosing beats typing: the address is on the server already, and an author who
        // types one is an author who can mistype one.
        onServerLabel: "Projects on connected servers",
        onServerHint: "Choose one, or type a project address below.",
        onServerEmpty: "This server holds no projects yet.",
        onServerLoading: "Asking the server...",
        onServerNoToken: "Studio cannot ask this server what it holds. Add it again with its token.",
        onServerRefused: "This server would not accept the stored token. Add it again with a new one.",
        onServerUnreachable: "This server did not answer.",
        onServerUnknown: "This server answered with something Studio could not read.",
        onServerMadeBy: "made by {name}",
        parsedName: "Project on the server",
        // Said before they choose, not after: the emptiness check runs in the main process and a
        // refusal there is a refusal after the author has already committed to the folder.
        destinationHint: "Must be a new or empty folder.",
    },
    // The clone flow's last page - the one that touches the network.
    clone: {
        subtitle: "This copies the whole project onto this machine.",
        // No percentage: the backend reports a clone's progress only once it has finished, so a
        // bar here would sit at zero and then disappear.
        working: "Copying the project from the server…",
        error: {
            failedTitle: "Clone failed",
            generic: "The project could not be fetched from the server.",
            // A repository on a Team server is not necessarily a Studio project. The files are
            // named because they are real, and they are why this folder cannot be reused.
            notAProjectTitle: "This is not a NarraLeaf Studio project",
            notAProject: "The copy finished, but it holds no Studio project file. The copied contents are in {path}",
        },
    },
    review: {
        template: "Template",
        notSpecified: "Not specified",
        // Replaces the version-control row for a project being made for a server: sending a
        // project is what puts it under version control, so both rows would be one answer.
        server: "Server",
    },
    // User-facing errors surfaced by the wizard validation/creation services.
    validation: {
        templateFailed: "The template's content could not be copied into the project.",
        nameRequired: "Project name is required",
        locationRequired: "Project location is required",
        templateRequired: "Project template is required",
        stageSizeRequired: "Stage size is required",
        invalidPath: "Invalid path",
        notADirectory: "That path exists but is not a directory. Choose a directory, or create a new one.",
        cannotWrite: "Cannot write to that directory. Check its permissions, or choose another.",
        notEmpty: "That directory is not empty. Choose an empty one, or create a new one.",
        validationFailed: "Directory validation failed",
        failedToValidate: "Failed to validate directory",
        selectFailed: "The folder picker could not be opened. Try again.",
        checkExistenceFailed: "Failed to check directory existence",
        checkIsDirFailed: "Failed to check if path is directory",
        listContentsFailed: "Failed to list directory contents",
        selectDirectoryFailed: "Failed to select directory",
        createFailed: "Failed to create project",
        pickToGrantAccess: "This location cannot be accessed. Choose the folder with the button beside the box.",
    },
} as const;
