/** `devMode` - the Dev Mode window/overlay: run surface, session status, and the live-debug tools. */
export const devMode = {
    title: "Dev Mode",
    agentHeldCapsule: "{client} is using Dev Mode",
    agentHeldFallbackClient: "Agent",
    agentHeldReadOnly: "Read-only for now",
    agentTakeOver: "Take over",
    agentTakenOverCapsule: "You took over Dev Mode",
    agentTakenOverPaused: "{client} is paused",
    agentHandBack: "Continue",
    dismiss: "Dismiss",
    surfaceUnavailable: "Surface not available",
    waitingPayload: "Waiting for Dev Mode payload…",
    surfaceNotFound: "Surface not found: {surfaceId}",
    // Said by the three places that point Studio at a row: the Issues panel, the debug menu,
    // and a timeline row. Held once - three copies of one sentence is how they drift apart.
    openInStudio: "Open in Studio",
    openInStudioFailed: "No workspace window is open for this project.",
    issues: {
        // One word, like every other panel in the drawer.
        title: "Issues",
        // This list and this tally hold the failures THE RUNNING GAME reported, and say so. Dev Mode
        // does not run the project check and is not meant to: a bare "Nothing has failed" or a bare
        // "0 errors" is read as a clean project, which is a verdict nothing here is in a position to
        // give - a project whose check has a hundred errors to say about can play a scene without
        // reporting one. "This run" is exactly what is counted: the list is emptied every time the
        // bundle reloads, because the rows it points into have been replaced.
        empty: "Nothing has failed in this run",
        // The heading over a launch/reload failure, which happened before there was a story to point
        // into. It says what the message is about, since unlike every other entry it has no location.
        sessionFailure: "Session failed to start",
        atLine: "Line {line} · {scene}",
        inScene: "In {scene}",
        // A Game UI blueprint failed. It has no story row - the author was drawing an interface, not
        // writing a scene - so the place it names is the surface they drew.
        onSurface: "On {surface}",
        // A surface the document no longer has: said as gone, never by its id.
        onSurfaceGone: "On a page no longer in this project",
        // The third kind of place a report has: a plugin, for something true of the session rather
        // than of a row or a drawing.
        onPlugin: "Plugin {plugin}",
        // Which plugins run is decided the way a build decides it, so a plugin the project does not
        // depend on does not run here either. Said rather than merely done: its nodes degrade to the
        // unknown-node stub, and a stub nobody explained is an author debugging their own graph.
        pluginNotDeclared: "{plugin} is installed but not among this project's plugin dependencies. It does not run in this session and is not included in a build. Rescan them in Project ▸ App.",
        pluginUnusable: "{plugin} is among this project's plugin dependencies and cannot be loaded. It does not run in this session and is not included in a build. Check its status in Project ▸ App.",
        // A plugin this project does run, whose runtime entry threw. Its nodes and widgets stay
        // unregistered and draw as the unknown-node stub, which reads as a mistake in the graph.
        pluginEntryFailed: "{plugin} failed to load: {error}. Its blueprint nodes and widgets are not registered in this session.",
        // The list of runtime plugins could not be read at all, so this names no plugin.
        pluginListFailed: "The runtime plugin list could not be read: {error}. No plugin runs in this session.",
        // A widget on a surface asked for an asset and drew nothing. `{property}` is the inspector's
        // own label for the field and `{element}` the name the author gave the element (a surface's
        // name, for its background). Three kinds of failure because the author does three different
        // things about them: re-point the field, replace the file, or fix the binding feeding it; the
        // unreadable one names the asset when the project has a name for it. None of them prints the
        // value asked for - for a missing asset that is an id, which names nothing.
        assetMissing: "“{property}” on “{element}” refers to an asset that is no longer in this project.",
        assetUnreadable: "“{property}” on “{element}” refers to an asset that could not be read.",
        assetUnreadableNamed: "“{property}” on “{element}” refers to “{asset}”, which could not be read.",
        assetNotAsset: "“{property}” on “{element}” is set to a value that is not an asset.",
        noLocation: "Could not be traced to a line",
        viaPlayHead: "where playback was",
        stack: "Stack",
        dismissAll: "Dismiss all ({count})",
        // See `empty` above for why the run is named. Each slot is one whole count with its noun,
        // from `common.count.*`.
        counts: "{errors} · {warnings} in this run",
    },
    // The drawer's panels are named for their SUBJECT, one word each: Story, Interface, Debugger.
    // They are parallel on purpose - "Story Runtime" and "Blueprint DevTools" beside each other read
    // as two products rather than as two views of one running game, and the drawer only ever shows
    // one at a time. The key groups still carry their old names; the panels do not.
    devtools: {
        title: "Interface",
        menuAria: "Preview debug tools",
        openMenu: "Open preview debug tools menu",
        closeMenu: "Close preview debug tools menu",
        panelsAria: "Interface panels",
        // The line the game is on right now, opened in the story editor. Named for the row
        // rather than for the window, because what the author is after is the line.
        locateRow: "Open this line in Studio",
        // A picture of the game sent to the workspace, which asks for a note and opens a Team thread.
        playtestFeedback: "Send a playtest note",
        skipToNextChoice: "Skip to next choice",
        skipToNextChoiceBusy: "Skipping…",
        // Takes the debug button off the game for this window. The item shows its own chord, which
        // is what makes it safe to offer - it is the only way back.
        hide: "Hide this button",
    },
    tabs: {
        blueprints: "Blueprints",
        output: "Output",
        // NOT "Scope": the debugger has a tab by that name holding a paused frame's variables, and
        // this one holds the host's own runtime state, which belongs to no frame.
        uiState: "UI state",
        variables: "Variables",
        context: "Context",
        timeline: "Timeline",
        scene: "Scenes",
    },
    runtime: {
        title: "Story",
        panelsAria: "Story panels",
        snapshot: "Snapshot",
        snapshotDefault: "Defaults",
        noStory: "No story is running",
        noVariables: "No variables declared",
        noRows: "No rows in this scene",
        jumpFailed: "Couldn't jump to that line. The game stays where it was",
        openRowFailed: "Couldn't open that line in Studio. Check that the workspace is still open",
        // Execution context: the scene that is running, the containers the play head sits inside, and
        // the branches of a parallel. Headings only - each one is followed by the answer.
        contextScene: "Scene",
        contextInside: "Inside",
        contextRunning: "Running",
        currentScene: "Current",
        // Scene map: the numeric counter the map is labelled against, and the value the RUNNING game
        // currently holds for it (shown only when the runtime can actually answer — a default is not
        // a live value).
        focusNone: "No focus",
        focusLive: "Live value",
    },
    // The debug drawer's dock/float toggle. Each label names what the click will DO, not the state
    // it is in - same shape as `devtools.openMenu` / `devtools.closeMenu` above, and the only thing
    // that tells a reader (or an acceptance run) which mode the panel is currently in.
    /**
     * The blueprint debugger: breakpoints, the stop, and stepping. Every label here is the DevTools
     * word for the same idea - an author who has debugged JavaScript already knows what "Step over"
     * does, and inventing a different word would only cost them that.
     */
    debugger: {
        title: "Debugger",
        openGraph: "Show graph",
        graphPicker: "Graph",
        pickGraph: "Pick a graph to view.",
        statusRunning: "Running",
        statusPausePending: "Pausing at the next node…",
        statusBreakpoint: "Paused on a breakpoint",
        statusStepped: "Paused",
        resume: "Resume",
        pause: "Pause",
        stepOver: "Step over",
        stepInto: "Step into",
        stepOut: "Step out",
        callStack: "Call stack",
        scope: "Scope",
        scopeEmpty: "No variables in scope",
        eventPayload: "Event",
        nodeOutputs: "Node outputs",
        breakpoints: "Breakpoints",
        breakpointsEmpty: "No breakpoints. Right-click a node in the graph to add one.",
        removeAllBreakpoints: "Remove all breakpoints",
        missingNode: "Missing node",
        syncGraphNotice: "This graph is evaluated synchronously, so breakpoints in it never stop.",
    },
    /**
     * The Saves panel: the slots on disk, what is inside the selected one, and the project-wide
     * persistent store that is inside none of them.
     *
     * The failure wording is deliberately flat. Loading an old save into an edited story is where
     * saves end up, not an accident, so the text names the one fact an author can act on - which
     * element the save still poses - and says what happened to the run, and stops.
     */
    saves: {
        title: "Saves",
        refresh: "Refresh",
        slots: "Slots",
        noSaves: "No saves",
        load: "Load save",
        delete: "Delete save",
        deleteArmed: "Click again to delete this save",
        selectSlot: "Select a save to read it",
        unreadable: "This save could not be read",
        contents: "Contents",
        noStory: "No story is running, so namespaces cannot be named",
        savedScope: "Saved variables",
        unclaimed: "Unclaimed keys",
        visited: "Visited",
        visitedScenes: "Scenes",
        visitedOptions: "Options",
        loaded: "Loaded",
        loadedWithLosses: "Loaded, with losses",
        droppedBacklog: "Backlog lines dropped: {count} of {total}. Their rows no longer exist.",
        unclaimedOnLoad: "Keys with no declared variable: {count}",
        missingElement: "This save poses an element the story no longer has: {id}",
        unresolvedIds: "Compiled ids: {ids}",
        gameUnchanged: "The running game is unchanged.",
        gameRestored: "The running game was put back.",
        gameLost: "The running game could not be put back.",
        persistent: "Persistent variables",
        noPersistent: "No persistent variables declared",
        otherKeys: "Other keys",
    },
    /**
     * The Layers panel: everything on screen at once, bottom to top, and who owns input.
     *
     * Each row states what it takes rather than what it is, because that is the question the panel
     * is opened with: a modal layer leaves everything under it taking no clicks, and exactly one row
     * anywhere on the stack takes the keys.
     */
    layers: {
        // One word, like every other panel in the drawer.
        title: "Layers",
        empty: "Nothing is on screen",
        stack: "Stack, bottom to top",
        // The four kinds of thing on screen, by the names the docs give them.
        stage: "Stage",
        gameUi: "Game UI",
        page: "Page",
        layer: "Layer",
        // A Game UI surface stepped off the screen while a page is drawn over the stage.
        faded: "Faded out",
        // The dialogue box put away with Hide Dialog: transparent, and still mounted.
        dialogHidden: "Hidden",
        // A page the stack holds and the screen does not draw: hidden by the running game, or
        // under the page on screen.
        hiddenForGame: "Hidden while the game runs",
        returnsOnBack: "Shown again on Go back",
        onScreenCount: "{onScreen} of {total} on screen",
        offScreen: "Not on screen",
        offScreenNote: "A layer stays off screen while this project has no surface with its id.",
        exitPending: "A layer is still leaving the screen",
        queued: "Waiting for a group",
        takesClicks: "Takes clicks",
        takesNoClicks: "Takes no clicks",
        // A display-only Game UI slot, the notifications.
        takesNoInput: "Takes no clicks or keys",
        keyboard: "Keyboard",
        modal: "Modal",
        dismissible: "Go back closes it",
        notDismissible: "Go back does not close it",
        group: "Group: {group}",
        owner: "Shown by {owner}",
    },
    panel: {
        float: "Float panel",
        dock: "Dock panel",
    },
    blueprints: {
        empty: "No blueprints",
        openWorkspace: "Workspace",
        cannotOpen: "This blueprint cannot be opened from preview.",
        openFailed: "Unable to open blueprint.",
        /**
         * A script's row, expanded. "Loaded" is the whole of what can go wrong before a handler is
         * reached: a script that failed to compile or threw while it was being evaluated has no
         * module, and every event it declares silently does nothing.
         */
        scriptLoaded: "Loaded",
        scriptNotLoaded: "Not loaded",
        /** What the file exports, against what this position actually calls. */
        scriptExports: "Exports: {names}",
        scriptCalls: "Called here: {names}",
        scriptExportsNone: "Exports nothing",
    },
    output: {
        logLevel: "Log Level",
        empty: "No output",
        level: {
            log: "Log",
            verbose: "Verbose",
        },
    },
    // Interface ▸ UI state. Host runtime state, not a call frame's scope - the group is named for
    // the tab so the two "scope"s in this drawer stay one word apart in the source as well.
    // No `persistence` key: that block moved to the Saves panel, which shows the same store by name.
    uiState: {
        surface: "Surface",
        global: "Global",
        widget: "Widget",
        hover: "hover",
        active: "active",
        focus: "focus",
        variants: "variants",
    },
} as const;
