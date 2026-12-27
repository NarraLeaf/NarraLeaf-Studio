/** `project` - the Project settings sidebar: overview hub plus six slide-in sub-pages. */
export const project = {
    // A row names what is inside it. These were sentences about what each page was for, which read
    // as claims rather than contents and did not survive the merge: a page holding three parts
    // cannot be summed up in a claim, but it can list what it holds.
    nav: {
        app: {
            title: "App",
            description: "Name, version, icons, and plugins",
        },
        game: {
            title: "Game",
            description: "Saving, player defaults, and audio tracks",
        },
        // Named for the page, not for its one current part: the palette is what is here today, and
        // typography and the rest of a project's look are meant to join it.
        design: {
            title: "Design",
            description: "Colors, fonts, and the controls they paint",
        },
        project: {
            title: "Project",
            description: "The distribution key, project check rules, and what stops a build",
        },
        runtimes: {
            title: "Runtimes",
            description: "Live2D and Spine drawing runtimes",
        },
        settings: {
            title: "Settings",
            description: "Security, signing, compression, loading, letterbox, and mobile",
        },
    },
    // The headings that tell one part of a sub-page from the next. A heading is a noun, never a
    // sentence: the rows under it say what they do.
    group: {
        details: "Details",
        appTags: "Build variants",
        dlc: "DLC",
        userData: "Player files",
        icons: "Icons",
        window: "Window",
        screenEffects: "Screen effects",
        dependencies: "Dependencies",
        saving: "Saving",
        olderSaves: "Older saves",
        language: "Language",
        dialogue: "Dialogue",
        playerDefaults: "Player defaults",
        audioTracks: "Audio tracks",
        // The two parts of the Brand sub-page. The colors an author decides, and the slots that
        // follow them; the rest of that page's words are in the `brand` namespace, beside the model
        // whose ids they name.
        brandColors: "Colors",
        brandControls: "Controls",
        // The third part of the Design sub-page: the fonts everything else is set in by default.
        typography: "Typography",
        distribution: "Distribution key",
        linting: "Project check",
        security: "Security",
        signing: "Signing",
        imageCompression: "Image compression",
        audioCompression: "Audio compression",
        videoCompression: "Video compression",
        loading: "Loading",
        crash: "Crashes",
        letterbox: "Letterbox",
        mobile: "Mobile",
        player: "NarraLeaf Player",
    },
    /** The two ways a track's settings can be stated. */
    compressionMode: {
        auto: "Automatic",
        advanced: "Advanced",
    },
    distribution: {
        description: "Kept with the project and shared by everyone who builds it. A build accepts only patches made under the key it was built with.",
        absent: "No key yet.",
        rotatedAt: "Last replaced {date}.",
        createAction: "Create",
        replaceAction: "Replace",
        replaceConfirm: "Replace the distribution key?",
        replaceConfirmDetail: "Builds already released under the current key will not accept patches made after this.",
    },
    home: {
        untitledProject: "Untitled project",
    },
    subPage: {
        backAria: "Back to project overview",
    },
    /**
     * Said at the top of a project page when its settings are read-only.
     *
     * The project's configuration is one file that no freeze lets through, so all of these fields
     * grey out together - and a tooltip on a disabled field is awkward to reach at all.
     *
     * ⚠ The live sentence does NOT list what is still editable. Three tables reachable from these
     * pages have documents of their own that a session carries, and naming them here would be a
     * list that falls behind the vocabulary; "what the session carries" cannot.
     */
    frozen: {
        live: "The project's own settings are read-only during a live session. What is still editable here is what the session carries.",
        frozen: "The project's own settings are read-only while the project is frozen.",
    },
    // A change to a project setting that did not reach the project file, from any surface that
    // changes one. Named as the file, because that is what the author can go and look at, and
    // followed by what the disk said when that is something to act on
    // (`workspace.shell.save.reason`). The change is not kept - the setting goes back to what the
    // file holds - so nothing here speaks of trying again.
    writeFailed: {
        plain: "Could not save the project file.",
        withReason: "Could not save the project file. {reason}",
    },
    details: {
        nameLabel: "Application Name",
        namePlaceholder: "Application name",
        nameRequired: "Application name is required.",
        identifierLabel: "Identifier",
        identifierHelper: "Set when the project was created and used for packaging.",
        versionLabel: "Version",
        authorLabel: "Author",
        authorPlaceholder: "Author, organization, or email",
        websiteLabel: "Website",
        // Shown in the packaged app's file properties and About box. Editable here rather than only
        // in the build dialog, which now reads it back instead of asking for it.
        copyrightLabel: "Copyright",
        copyrightPlaceholder: "© Your Studio",
        // The long form, kept apart from the line above because they reach different readers: one
        // line goes into the binary's file properties, this goes into a file players can open.
        copyrightTextLabel: "Copyright Notice",
        copyrightTextPlaceholder: "Fonts, music and assets used, and who they belong to…",
        copyrightTextHelper: "Shipped beside the game as COPYRIGHT.txt. No file is shipped when this is empty.",
        descriptionPlaceholder: "Describe the project…",
        required: "Required",
    },
    // Where a shipped game writes what belongs to the player. Stated, not offered: nothing on this
    // part is a setting, and it names no storefront, because which of them to hand this to is the
    // author's decision. The description says what the paths are, and stops there.
    userData: {
        description: "Where a shipped desktop game keeps the player's saves and progress.",
        windowsLinux: "Windows and Linux",
        windowsLinuxDescription: "Where a Windows or Linux build keeps the player's files.",
        macos: "macOS",
        macosDescription: "Where a macOS build keeps the player's files.",
        mode: {
            appRoot: "In the game's folder",
            userData: "In the player's user folder",
        },
        // Stands in for the folder a player put their copy of the game in, which is a path only
        // their own machine can spell.
        gameFolder: "<game folder>",
        copy: "Copy locations",
        copied: "Locations copied.",
        copyFailed: "Could not copy the locations.",
        platform: {
            windows: "Windows",
            macos: "macOS",
            linux: "Linux",
        },
        content: {
            saves: "Save slots",
            persistence: "Persistent variables, unlocked content, and plugin data",
        },
    },
    // Build variants: the editions the same project ships as. What a variant is and what inheriting
    // means live in the `appTags` help topic, reached by the `?` on this heading; the words here name
    // controls and say what pressing one does.
    appTags: {
        add: "Add variant",
        // Names for the undo steps these leave behind ("Undo delete variant Demo").
        history: {
            add: "add variant {name}",
            rename: "rename variant to {name}",
            delete: "delete variant {name}",
            edit: "edit build variants",
        },
        newTagName: "New Variant",
        nameTitle: "Name",
        fields: {
            displayName: "Application name",
            identifier: "Identifier",
            version: "Version",
        },
        // Sits beside a field only while that field states a value of its own, so it is the mark of
        // an override as well as the way out of one.
        restore: "Restore",
        // Heading for the scene lists, shown only where the project holds something that can start a
        // scene the build cannot read. Each list below it is labelled with that thing's own name.
        reachableTitle: "Scenes these can start",
        /**
         * Where this edition sits on each build-time asset axis. Only shown once the project's art
         * varies by edition; the values are the axis's own, so there is nothing to type.
         */
        assetAxesTitle: "Art this edition uses",
        assetAxisUnset: "Same as the main build",
        // The addresses a build of this variant may hand to the player's browser. Named for what the
        // list decides rather than for the mechanism, and stated as a group: a variant has its own
        // list or reads the project's.
        // The page a build of this variant shows when its story runs out of rows. Named for what an
        // author sees happen rather than for the engine event behind it.
        ending: {
            title: "Page shown when the story ends",
            // A real choice, not the empty state: the last frame stays on screen, which is what
            // every build did before this field existed.
            none: "Show nothing",
            // A variant that states no page and inherits none: what a build that cuts the story refuses.
            unset: "Not chosen",
            // A stored page the project no longer has. Named, never shown as its id.
            missing: "Deleted page",
        },
        // Beside Delete inside an open variant: the count the confirmation is about to be about.
        usedBy: {
            one: "Used by {count} reference",
            other: "Used by {count} references",
        },
        delete: "Delete",
        deleteConfirm: "Delete \"{name}\"?",
        // The honest consequence: nothing pointing at this variant is rewritten, so those references
        // read the release values from now on. `{name}` is the release variant's name, interpolated
        // rather than written here so this line follows it if it is ever renamed.
        deleteDetail: {
            one: "{count} reference falls back to {name}.",
            other: "{count} references fall back to {name}.",
        },
        // The second half of that consequence, for the references that are rows in the script: a cut
        // point is kept, and one that names no variant ends nothing.
        deleteDetailCuts: {
            one: "{count} cut point stays in the script and stops taking effect.",
            other: "{count} cut points stay in the script and stop taking effect.",
        },
    },
    dlc: {
        add: "Add DLC",
        // Names for the undo steps these leave behind ("Undo delete DLC Summer Route").
        history: {
            add: "add DLC {name}",
            rename: "rename DLC to {name}",
            delete: "delete DLC {name}",
            edit: "edit DLC",
        },
        newDlcName: "New DLC",
        nameTitle: "Name",
        // The id is the filename, so the field says what the file will be called rather than
        // explaining what an id is. It is the one thing here a player ever sees.
        idTitle: "Id",
        idFile: "Ships as {file}",
        // Changing it is allowed and is not a rename: copies already delivered keep the old name.
        idChangeConfirm: "Change the id to \"{id}\"?",
        idChangeDetail: "Copies already delivered keep the old filename, and a story marked for the old id stops naming this DLC.",
        idChangeAction: "Change",
        // Which builds this DLC loads into. A build of another variant refuses it.
        attachTitle: "Loads into",
        delete: "Delete",
        deleteConfirm: "Delete \"{name}\"?",
        deleteDetail: {
            one: "{count} story goes back into the base build.",
            other: "{count} stories go back into the base build.",
        },
    },
    assets: {
        master: "Choose the app icon",
        override: "Override",
        chooseOverride: "Choose an image for this platform",
        clearOverride: "Use the app icon here",
        inset: "Inset",
        background: "Background",
        clearBackground: "Keep transparency",
        transparent: "None",
        icnsPreview: "ICNS preview",
        // An icon operation that failed. The picked file is named by its own file name, never its
        // path; `readFailed` may be followed by one of `assets.reference.reason`. `failed` is for
        // anything that is not one of the others.
        pickFailed: "The file picker could not be opened.",
        unsupported: "“{name}” cannot be used as an icon.",
        readFailed: "“{name}” could not be read.",
        failed: "Could not update the icons.",
        target: {
            macos: "macOS",
            windows: "Windows",
            linux: "Linux",
            android: "Android",
            ios: "iOS",
            web: "Web",
        },
    },
    game: {
        autoSaveTitle: "Automatic saving",
        autoSaveDescription: "Saves the playthrough on a timer. A crash loses at most one interval.",
        autoSaveIntervalTitle: "Save every",
        autoSaveIntervalDescription: "How often the playthrough is saved. Nothing is written unless the story advanced.",
        autoSaveIntervalUnit: "s",
        autoSaveSlotsTitle: "Autosaves kept",
        autoSaveSlotsDescription: "Autosaves rotate through this many slots, oldest first. They are separate from the player's own save slots.",
        // The two policies for a save written by another build. Worded around what the player gets,
        // not around the comparison behind it: an author choosing here is deciding what happens to
        // somebody's playthrough. A slot that is not restored is also not listed.
        // Each row is named for the case it answers for, as a noun phrase. The condition itself is
        // the description's job, and it is one clause.
        saveCompatibleTitle: "Saves from another project version",
        saveCompatibleDescription: "The story is unchanged and only the project version differs.",
        saveIncompatibleTitle: "Saves from before a story change",
        saveIncompatibleDescription: "The story was edited after the save was written.",
        saveResume: "Restore progress",
        saveDiscard: "Do not restore progress",
        saveResumeScene: "Return to where it stopped",
        saveForce: "Restore progress anyway",
        // A language change during a game reaches further than the lines still to be shown, so
        // the row is named for the moment rather than for the setting, and each answer says what
        // the player gets rather than what the game does to get there.
        languageInGameTitle: "Changing language during a game",
        languageInGameDescription: "On a title screen the language changes immediately, whichever is set.",
        languageResume: "Restart and continue where they were",
        languageRestart: "Restart without keeping the playthrough",
        languageNextLaunch: "Apply the next time the game is started",
        // The author's own pacing value, on a page otherwise full of the player's. The row says
        // what the player gets from it; that it is not theirs to change is the group it sits in.
        autoForwardPauseTitle: "Pause length under auto forward",
        autoForwardPauseDescription: "How long a pause that waits for a click holds a line while the player has auto forward on. Scaled by game speed.",
        autoForwardPauseUnit: "ms",
    },
    // The Player defaults group: the value each player setting starts at. Every one of these is
    // still the player's to change while they play, and what they change is kept, so the wording
    // stays on "starts at" rather than promising anything the settings screen will not honour.
    preferences: {
        // One line on the group heading, not a paragraph in the page. Everything else it used to
        // say is either visible in the rows or of no use to the author reading them.
        intro: "The starting value of each setting for a player who has not changed it. Players can change all of them, and their choices are kept.",
        group: {
            dialogue: "Dialogue",
            skipping: "Skipping",
            // Not "Audio": the mixer sits on the same page now, and two headings called Audio one
            // scroll apart is exactly the confusion the merge was meant to remove.
            audio: "Sound",
        },
        unit: {
            percent: "%",
            ms: "ms",
            cps: "cps",
        },
        cps: {
            title: "Text speed",
            description: "Characters typed per second.",
        },
        textRevealDuration: {
            title: "Text fade in",
            description: "How long a newly typed character takes to reach full strength. Zero types it at full strength; high text speeds shorten it.",
        },
        gameSpeed: {
            title: "Game speed",
            description: "Scales both the typing speed and the auto-forward wait.",
        },
        autoForward: {
            title: "Auto forward",
            description: "Advances once a line has finished displaying.",
        },
        autoForwardDelay: {
            title: "Auto forward wait",
            description: "How long auto forward waits at the end of a line. Scaled by game speed.",
        },
        showDialog: {
            title: "Show the dialogue box",
            description: "When off, the game starts with the dialogue box hidden.",
        },
        skip: {
            title: "Allow skipping",
            description: "When off, the skip key does nothing.",
        },
        skipReadText: {
            title: "Skip read text only",
            description: "Skipping stops when it reaches a line the player has not read yet.",
        },
        skipDelay: {
            title: "Skip delay",
            description: "How long the skip key is held before continuous skipping starts.",
        },
        skipInterval: {
            title: "Skip interval",
            description: "Time between lines while skipping. Higher is slower.",
        },
        globalVolume: {
            title: "Master volume",
            description: "Applies to all audio.",
        },
        bgmVolume: {
            title: "Music volume",
            description: "The Music track.",
        },
        soundVolume: {
            title: "SFX volume",
            description: "The SFX track.",
        },
        voiceVolume: {
            title: "Voice volume",
            description: "The Voice track.",
        },
        voiceEndMode: {
            title: "When a voiced line ends",
            description: "Two voice clips never play at once, whichever option is selected.",
            option: {
                stop: "Stop the clip",
                fade: "Fade the clip out",
                none: "Continue playing",
            },
        },
        voiceFadeDuration: {
            title: "Voice fade",
            description: "How long the fade lasts. Only used when the clip fades out.",
        },
        muteOnWindowBlur: {
            title: "Mute when unfocused",
            description: "Silences the game while another window is in front.",
        },
    },
    // The Audio sub-page: the project's mixer, as a tree of buses. One collapsed row per bus with
    // its fields behind a disclosure, so the labels below are labels rather than headings - the
    // explanation they used to each carry is stated once, in `intro`. A paragraph repeated on every
    // track is noise; the same paragraph once is documentation.
    audio: {
        // What a bus is and how the mix multiplies now lives in the `audio` help topic, reached by
        // the `?` in this section's header. It was a paragraph here, and before that the same
        // paragraph on every field of every track.
        add: "Add track",
        // Names for the undo steps these leave behind ("Undo delete track Ambience").
        history: {
            add: "add track {name}",
            delete: "delete track {name}",
            edit: "edit audio tracks",
        },
        newTrackName: "New Track",
        nameTitle: "Name",
        parentTitle: "Routes into",
        parentMaster: "Master output",
        volumeTitle: "Volume",
        volumeUnit: "%",
        loopTitle: "Loop by default",
        loopDescription: "Clips played on this track repeat unless the action that plays them specifies otherwise.",
        duplicate: "Duplicate",
        delete: "Delete",
        // Sits beside Delete inside an open bus: the count the confirmation is about to be about.
        usedBy: {
            one: "Used by {count} reference",
            other: "Used by {count} references",
        },
        deleteConfirm: "Delete \"{name}\"?",
        // The honest consequence: nothing pointing at this track is rewritten, so those references
        // resolve to the seeded bus for their own shape from now on - which one depends on what is
        // playing, so naming a single track here would be a guess.
        deleteDetail: {
            one: "{count} reference falls back to its default track.",
            other: "{count} references fall back to their default track.",
        },
        // Children are promoted rather than deleted, and the author is told where they land.
        deleteChildren: {
            one: "{count} track under it moves to {parent}.",
            other: "{count} tracks under it move to {parent}.",
        },
        // The player's own volume sliders, which alias onto the three seeded buses.
        // The three seeded tracks, shown by these words while they keep the names they were created with.
        builtinName: {
            bgm: "Music",
            sound: "SFX",
            voice: "Voice",
        },
        slider: {
            bgm: "Music volume",
            sound: "SFX volume",
            voice: "Voice volume",
            // A bus hanging off master through none of the three has no alias of its own, so the
            // only player control over it is the one that governs everything.
            global: "Master volume",
        },
    },
    settings: {
        // What the shipped game does when it stops working. The choice is who the build is for:
        // the author testing it, a player holding it, or a machine running it unattended.
        preloadBehaviorTitle: "Preload behavior",
        preloadBehavior: {
            auto: "Automatic",
            blocking: "Blocking",
        },
        preloadBehaviorNote: {
            blocking: "Only when preloading causes problems",
        },
        preloadBehaviorDetail: {
            auto: "The game is shown once the opening scene's first frame is ready. Its remaining images keep loading behind it.",
            blocking: "The game is shown once every image the opening scene uses has loaded.",
        },
        crashPolicyTitle: "When the game stops working",
        crashPolicyDescription: "The failure is written to the game's log in all three cases.",
        crashPolicy: {
            details: "Show the error",
            log: "Report only that it stopped",
            restart: "Restart the game",
        },
        networkPolicyTitle: "Network policy",
        networkPolicy: {
            off: "No network access",
            allowlist: "Allowlisted addresses only",
            any: "Any address",
        },
        networkPolicyDetail: {
            off: "Every HTTP and HTTPS request is refused.",
            allowlist: "Only addresses on the allowlist below can be requested. Every other request is refused.",
            any: "The game can request any internet address over HTTP or HTTPS. Local-network addresses are still refused; list one on an allowlist to reach it.",
        },
        networkPolicyWebHint: "The Web export is served over HTTP and cannot enforce No network access. The allowlist is enforced.",
        networkAllowlist: {
            title: "Network request allowlist",
            description: "One address or host pattern per row.",
            matchHint: "A host written alone covers every path under it. * can replace the first host label (*.example.com) or end a path (/v1/*). The scheme, the host and the port must match exactly.",
            placeholder: "https://api.example.com/*",
            invalid: "Enter an http:// or https:// address. Use * as a leading host label or at the end of a path.",
            add: "Add address",
            remove: "Remove address",
            fromPlugins: "Declared by installed plugins",
            sidecarNote: "A program a plugin ships runs outside the game process and is not covered by the allowlist.",
        },
        encryptAssetsTitle: "Encrypt assets",
        encryptAssetsDescription: "Encrypt assets, plugin code and the story bundle in packaged and previewed desktop builds. Does not affect Dev Mode.",
        encryptAssetsWebHint: "Web, Player, Android and iOS builds always ship without asset protection.",
        // The whole Signing group in one line. Every signable platform gets a row, whether or not this
        // machine can build it: a certificate is obtained days before the build that uses it, and
        // preparing one is why this sits in the panel rather than in the build dialog.
        signingDescription: "Which credential signs each platform. Certificates and passwords stay on this machine; the project stores only which one to use.",
        imageModeTitle: "Image compression settings",
        imageWebpQualityTitle: "WebP quality",
        imageWebpQualityDescription: "Quality passed to the WebP encoder, from 1 to 100.",
        imageMaxDimensionTitle: "Maximum image size",
        imageMaxDimensionDescription: "Backgrounds and interface images longer than this on their longest edge are scaled down. Character sprites and other images drawn at their own pixel size keep their size. 0 keeps every image at the size it was saved.",
        audioModeTitle: "Audio compression settings",
        audioBitrateKbpsTitle: "Audio bitrate",
        audioBitrateKbpsDescription: "AAC bitrate, in kbit/s.",
        audioSampleRateHzTitle: "Maximum sample rate",
        audioSampleRateHzDescription: "Audio recorded above this rate is resampled down to it. 0 keeps every recording at its own rate.",
        videoModeTitle: "Video compression settings",
        videoCrfTitle: "Video CRF",
        videoCrfDescription: "VP9 constant rate factor. Lower is better quality and a larger file.",
        videoMaxHeightTitle: "Maximum video height",
        videoMaxHeightDescription: "Video taller than this is scaled down. 0 keeps every clip at its own size.",
        compressImagesTitle: "Enable image compression",
        compressImagesDescription: "Re-encode images as lossy WebP, in every package this project builds. The files are much smaller, and the lost detail cannot be recovered.",
        imageQualityTitle: "Image quality",
        imageQualityDescription: "Quality used when compressing images, from 1 to 100.",
        compressAudioTitle: "Enable audio compression",
        compressAudioDescription: "Re-encode audio as AAC, in every package this project builds. The files are much smaller, and the lost detail cannot be recovered.",
        audioQualityTitle: "Audio quality",
        audioQualityDescription: "Quality used when compressing audio, from 1 to 100.",
        compressVideoTitle: "Enable video compression",
        compressVideoDescription: "Re-encode video as VP9, in every package this project builds. The files are much smaller, and the lost detail cannot be recovered.",
        videoQualityTitle: "Video quality",
        videoQualityDescription: "Quality used when compressing video, from 1 to 100.",
        // Not "Mobile orientation": it sits under the Mobile heading, and the repeated word cost the
        // label a second line in a 318px panel.
        orientationTitle: "Orientation",
        orientationDescription: "The orientation mobile builds lock the game to when it starts.",
        playerDescription: "For the .nlgame file that NarraLeaf Player installs; other builds do not use these.",
        publisherTitle: "Publisher ID",
        publisherDescription: "The first half of the game id. Leave it empty to use the author line. Changing it after release makes the game a different one, without its saves.",
        publisherMissing: "With no publisher ID and no author, a game by someone else with the same identifier would replace this one in NarraLeaf Player.",
        publisherPlaceholder: "my-studio",
        playerGameIdPreview: "Game id: {gameId}",
        playerWideTileTitle: "Wide tile",
        playerWideTileDescription: "Shown as a 2:1 tile in NarraLeaf Player. Leave it empty to use the project icon.",
        playerLargeTileTitle: "Large tile",
        playerLargeTileDescription: "Shown as a 4:3 tile in NarraLeaf Player. Leave it empty to use the project icon.",
        playerTileChoose: "Choose image",
        playerTileReplace: "Replace image",
        playerTileRemove: "Remove tile image",
        quickStartTitle: "Quick start",
        quickStartDescription: "Let NarraLeaf Player skip the title screen and start at the Start Game target.",
        orientation: {
            landscape: "Landscape",
            portrait: "Portrait",
            auto: "Follow device",
        },
        letterboxColorTitle: "Letterbox color",
        letterboxColorDescription: "Shown around the stage on screens of another aspect ratio.",
        letterboxImageTitle: "Letterbox image",
        letterboxImageDescription: "Drawn over the letterbox color. The stage covers its middle.",
        stageFitTitle: "Screen fit",
        /**
         * Where it applies, not what it does — the title and the two option labels already say
         * that, and this column is ~200px wide, where a long sentence wraps one word per line.
         */
        stageFitDescription: "Mobile builds and Dev Mode. Desktop and web always letterbox.",
        stageFit: {
            contain: "Letterbox",
            cover: "Fill and crop",
        },
        /** Named for what survives, not for what goes: an author decides what to keep. */
        cropAnchorYTitle: "Keep vertically",
        cropAnchorYDescription: "Kept when the screen is wider than the stage.",
        cropAnchorY: {
            top: "Top",
            center: "Center",
            bottom: "Bottom",
        },
        cropAnchorXTitle: "Keep horizontally",
        cropAnchorXDescription: "Kept when the screen is narrower than the stage.",
        cropAnchorX: {
            left: "Left",
            center: "Center",
            right: "Right",
        },
    },
    // Project -> App -> Screen effects. The `/vfx` sources Studio makes for a project, and the one
    // decision that is the same for all of them. What the rate costs is the `screenEffects` help
    // topic, reached by the `?` on this heading.
    window: {
        resizableTitle: "Resizable window",
        resizableDescription: "The player may drag the window to a size of their own. The stage keeps its shape inside it.",
        rememberTitle: "Remember the window",
        rememberDescription: "The game reopens at the size, position and screen mode it was last closed at.",
        fullscreenTitle: "Start full-screen",
        fullscreenDescription: "The game opens full-screen on a first launch.",
    },
    screenEffects: {
        // Named for the sources this reaches rather than for the command they belong to. A clip the
        // author imported plays at the rate it was made at, and nothing here changes that.
        frameRateTitle: "Weather frame rate",
        frameRateDescription: "Applies to snow, rain and sakura. Imported clips keep the frame rate they were made at.",
        frameRateOption: "{rate} fps",
    },
    dependencies: {
        rescan: "Rescan",
        scanning: "Scanning project…",
        empty: "No plugin dependencies.",
        /**
         * Above the list, one sentence per state the rows are in: what the state is, and where it is
         * put right. Each names its own cause, so a plugin that is not installed is never described
         * as installed at the wrong version. The words match the rows' (and so the Plugins panel's).
         */
        banner: {
            missing: {
                one: "A plugin this project uses is not installed. Install it from the plugins panel.",
                other: "{count} plugins this project uses are not installed. Install them from the plugins panel.",
            },
            /** Released by the Rescan button beside this banner, which is what the sentence ends on. */
            held: {
                one: "A plugin is off for this project. Its installed version is incompatible with the one this project was authored against. Click Rescan to use the installed version.",
                other: "{count} plugins are off for this project. Their installed versions are incompatible with the ones this project was authored against. Click Rescan to use the installed versions.",
            },
            needsAuthorization: {
                one: "A plugin this project uses needs authorization. Authorize it in the plugins panel.",
                other: "{count} plugins this project uses need authorization. Authorize them in the plugins panel.",
            },
            disabled: {
                one: "A plugin this project uses is disabled. Enable it in the plugins panel.",
                other: "{count} plugins this project uses are disabled. Enable them in the plugins panel.",
            },
            failed: {
                one: "A plugin this project uses failed to load. The plugins panel shows the error.",
                other: "{count} plugins this project uses failed to load. The plugins panel shows the errors.",
            },
            outdated: {
                one: "A plugin is older than the version this project was authored against.",
                other: "{count} plugins are older than the versions this project was authored against.",
            },
            /** A data-only dependency at another major: it still loads, so nothing holds it back. */
            incompatible: {
                one: "A plugin is installed at a version incompatible with the one this project was authored against.",
                other: "{count} plugins are installed at versions incompatible with the ones this project was authored against.",
            },
        },
        status: {
            ready: "Ready",
            outdated: "Outdated",
            missing: "Missing",
            incompatible: "Incompatible",
            /**
             * The author switched the plugin off in the Plugins panel, so nothing it contributes is
             * loaded anywhere. The same word the Plugins panel puts beside the switch itself: one
             * fact, one word, and the author who threw that switch reads the result of it here.
             */
            disabled: "Disabled",
            /**
             * Studio withheld the plugin from this project, because the installed version is
             * incompatible with the one the project was authored against. Studio's own verdict
             * rather than anything the author did, which is why it cannot borrow the switch's word,
             * and why it is the same sentence the Plugins panel writes for this state.
             */
            suppressed: "Off for this project",
        },
        meta: {
            requires: "Requires {version}",
            installed: "Installed {version}",
            builtIn: "Built-in",
            dataOnly: "data only",
        },
        usage: {
            blueprintNode: {
                one: "{count} node",
                other: "{count} nodes",
            },
            widget: {
                one: "{count} widget",
                other: "{count} widgets",
            },
            storage: {
                one: "{count} store",
                other: "{count} stores",
            },
            storyAction: {
                one: "{count} action",
                other: "{count} actions",
            },
            inlineTextEffect: {
                one: "{count} text effect",
                other: "{count} text effects",
            },
        },
    },
} as const;
