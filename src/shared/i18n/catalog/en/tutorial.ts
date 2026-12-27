/**
 * `tutorial` - the optional guided tour offered after first-run setup and
 * replayable from the Help menu.
 */
export const tutorial = {
    offer: {
        title: "Tutorial",
        description: "A skippable, chapter-based walkthrough that creates a starter project from the Skeleton template and introduces the main Studio tools.",
        start: "Start tutorial",
        skip: "Skip",
    },
    overlay: {
        progress: "Step {current} of {total}",
        exit: "Exit tutorial",
        back: "Back",
        next: "Next",
        finish: "Finish",
    },
    chapterProgress: "Part {current}: {name}",
    chapterComplete: {
        title: "Part complete",
        next: "Next up: {chapter}",
        startNext: "Start next part",
    },
    chapters: {
        creatingProject: "Create a project",
        workspaceOverview: "Workspace overview",
        storyEditor: "Story editor",
        characters: "Characters",
        uiEditor: "Interface editor",
        blueprint: "Blueprint editing",
        localizationAndVoice: "Localization and voice",
        productionBuild: "Production build",
    },
    launcher: {
        addProject: {
            title: "Add Project",
            description: "Select Add Project to create the tutorial project from the Skeleton template.",
            action: "Create project",
        },
    },
    wizard: {
        template: {
            title: "Skeleton template",
            description: "The Skeleton template is locked for this tutorial. It provides the starter story, characters, Title page, and Start button blueprint used in later chapters.",
        },
        project: {
            title: "Project details",
            description: "Enter a project name, App ID, and location. Version control stays enabled so the tutorial can restore the project at the end.",
        },
        stage: {
            title: "Stage and language",
            description: "Choose the stage size and the script language for the story.",
        },
        review: {
            title: "Review and create",
            description: "Check the project settings, then select Create Project to enter the workspace.",
        },
        waiting: "Creating the project…",
    },
    workspace: {
        overview: {
            title: "Workspace overview",
            description: "The Story panel, scene editor, and run controls are the main tools in the project workspace.",
        },
        storyPanel: {
            title: "Story panel",
            description: "The Story panel on the left lists stories, chapters, and scenes. The tutorial will open the entry scene next.",
        },
        scene: {
            title: "Scene editor",
            description: "The scene editor is a list of rows. Each row holds dialogue, narration, or a command.",
        },
        commands: {
            title: "Commands",
            description: "Type / or @ on a scene row to open the command menu for backgrounds, music, character actions, jumps, and other commands.",
        },
        manual: {
            title: "Command manual",
            description: "The command manual on the right lets you search commands and read their parameters and usage.",
        },
        run: {
            title: "Run the project",
            description: "Select the Run button to start a Dev Mode preview of the project.",
        },
    },
    story: {
        addRow: {
            title: "Write your first line",
            description: "Select Add row at the end of the scene editor.",
        },
        typeRow: {
            title: "Type a line",
            description: "Type any line in the highlighted row and press Enter to add it to the story.",
        },
    },
    characters: {
        add: {
            title: "Create a character",
            description: "In the Characters panel, select the Add character button.",
        },
        name: {
            title: "Name the character",
            description: "Enter any name and select Create. The Preset type is already selected.",
        },
        open: {
            title: "Open the character",
            description: "Select the new character in the list to open its editor.",
        },
        poseAdd: {
            title: "Add a pose",
            description: "In the Pose section of the character editor, select the + button.",
        },
        changeImage: {
            title: "Choose a pose image",
            description: "Select the change image button on the pose.",
        },
        group: {
            title: "Open the character artwork",
            description: "Expand the Characters folder in the image selector.",
        },
        pickAsset: {
            title: "Select Narra",
            description: "Select the Narra image to assign the portrait to the new character.",
        },
    },
    ui: {
        surfaces: {
            title: "Interface pages",
            description: "The UI panel lists every interface page. The tutorial opened the Title page for this chapter without changing it.",
        },
        editor: {
            title: "Interface editor",
            description: "The outline, toolbar, canvas, and properties panel work together to lay out pages and game UI.",
        },
        canvas: {
            title: "Design canvas",
            description: "Select elements on the canvas to inspect their layout and interaction settings. This chapter only explains the editor.",
        },
    },
    blueprint: {
        selectStart: {
            title: "Select the Start button",
            description: "In the UI outline, click the Start element.",
        },
        interaction: {
            title: "Open interactions",
            description: "In the properties panel, select the Interaction tab.",
        },
        entry: {
            title: "Open the control blueprint",
            description: "Select the blueprint entry to open the Start button's widget blueprint.",
        },
        cleared: {
            title: "Blueprint ready",
            description: "The tutorial cleared the existing nodes from this blueprint. Next you will add a Mouse Click node and a Start Game node.",
        },
        addClick: {
            title: "Add Mouse Click",
            description: "Select the + button in the blueprint toolbar.",
        },
        searchClick: {
            title: "Find Mouse Click",
            description: "Search for Mouse Click, or select it directly if it is already visible.",
        },
        pickClick: {
            title: "Choose Mouse Click",
            description: "Select the Mouse Click entry.",
        },
        placeClick: {
            title: "Place Mouse Click",
            description: "Move the preview into the middle of the canvas, then click an empty spot to place it.",
        },
        addStart: {
            title: "Add Start Game",
            description: "Select the + button again.",
        },
        searchStart: {
            title: "Find Start Game",
            description: "Search for Start Game, or select it directly if it is already visible.",
        },
        pickStart: {
            title: "Choose Start Game",
            description: "Select the Start Game entry.",
        },
        placeStart: {
            title: "Place Start Game",
            description: "Move the preview into the middle of the canvas, then click an empty spot to place it.",
        },
        connect: {
            title: "Connect the nodes",
            description: "Drag a wire from the then output pin on Mouse Click to the in input pin on Start Game.",
        },
        startStory: {
            title: "Choose a story",
            description: "Select the Story dropdown on the Start Game node, then choose a story.",
        },
        startScene: {
            title: "Choose a scene",
            description: "With a story picked, choose a starting scene from the Scene dropdown.",
        },
    },
    localization: {
        panel: {
            title: "Localization",
            description: "The Localization panel lists the source language and target languages for translations.",
        },
        table: {
            title: "Translation table",
            description: "Each language has a table for translating story lines and interface text.",
        },
        voice: {
            title: "Voice panel",
            description: "The Voice panel manages voiced languages and recording coverage.",
        },
        voiceTable: {
            title: "Voice table",
            description: "This is the voice table for the sample voiced language, where each line's recording status and audio file are managed.",
        },
    },
    build: {
        notice: "Tutorial mode does not start a build and generates no artifacts. Select Start Build to finish the tutorial.",
        overview: {
            title: "Production build",
            description: "Review the output settings. Nothing will be built or written in this chapter.",
        },
        commit: {
            title: "Finish the tutorial",
            description: "Select Start Build. The tutorial ends without starting a build or generating artifacts.",
        },
    },
    completion: {
        title: "Tutorial complete",
        description: "You can press F1 on supported features to open contextual help, or open the official documentation.",
        replayHint: "You can restart the tutorial at any time from Help > Tutorial.",
        restoreQuestion: "Do you want to restore the project to how it was before the tutorial started?",
        docs: "Open official documentation",
        keep: "Keep project",
        restore: "Restore project",
        restoring: "Restoring project…",
        restoreFailed: "The project could not be restored automatically. You can restore a revision manually from Version History.",
    },
} as const;
