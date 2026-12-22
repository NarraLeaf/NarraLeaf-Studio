/** `settings` - the Settings window (registry-driven; see appSettings.ts). */
export const settings = {
    title: "Settings",
    searchPlaceholder: "Search settings…",
    loading: "Loading settings…",
    noResults: "No settings match the search.",
    empty: "No settings available.",
    noneExposed: "No settings are exposed in this section.",
    invalidValue: "Please provide a valid value",
    persistFailed: "Failed to persist setting",
    resetToDefault: "Reset to default",
    customColor: "Custom color…",
    actionDone: "Done",
    // The download-source chooser (SettingValueType.Source): the sources Studio knows the address
    // of, then the field for one it does not.
    source: {
        official: "Official source",
        // The same empty stored value as `official`, worded for a build mirror: nothing is being
        // chosen there, the download just goes to where the tool publishes.
        noMirror: "No mirror",
        chinaMirror: "Mirror in China",
        // Placeholder of the last row, which is the field for an address Studio does not offer.
        customPlaceholder: "Custom address",
    },
    // The font chooser (SettingFontPicker): presets plus whatever is installed on this computer.
    fontPicker: {
        searchPlaceholder: "Search fonts…",
        presets: "Presets",
        installed: "Fonts on this computer",
        // Each row is set in its own face, so this is the specimen for a family whose NAME says
        // nothing about it — most CJK families are named in Latin.
        sample: "AaBb 字体",
        noMatches: "No fonts match the search.",
        loading: "Reading the fonts installed on this computer…",
        unavailable: "This build cannot list installed fonts. The presets above still work.",
        denied: "Studio could not read the installed fonts. Bring this window to the front and reopen the list.",
        failed: "Could not read installed fonts: {message}",
        notInstalled: "not installed",
    },
    // Category chrome - keys mirror the category `key` in appSettings.ts.
    groups: {
        update: "Updates",
        story: "Story editor",
        spellcheck: "Spell checking",
        snapshots: "Scene snapshots",
        textEditor: "Text editor",
        blueprint: "Blueprints",
        editorTabs: "Tabs and windows",
        cacheAndLogs: "Cache and logs",
        reset: "Reset",
    },
    categories: {
        general: {
            label: "General",
            description: "Application defaults, language, and notifications.",
        },
        appearance: {
            label: "Appearance",
            description: "Interface theme, accent colors, and motion preferences.",
        },
        editor: {
            label: "Editor",
            description: "Font rendering, lines, wrapping and layout defaults.",
        },
        workspace: {
            label: "Workspace",
            description: "Startup behavior, workspace history, and automatic saving.",
        },
        performance: {
            label: "Performance",
            description: "How much of this machine Studio spends, and how long you wait for it.",
        },
        shortcuts: {
            label: "Shortcuts",
            description: "Keys bound to each command throughout Studio.",
        },
        versionControl: {
            label: "Version control",
            description: "Checkpoints and the identity recorded on them.",
        },
        servers: {
            // The product, and under its full name: "Team" on its own reads as a word nobody
            // translated. An author meets the same name in the project wizard and in the corner of
            // the workspace; the panel under it still calls each machine a server.
            label: "NarraLeaf Team",
            description: "NarraLeaf Team servers this installation is signed in to, and the accounts it uses.",
        },
        network: {
            label: "Network",
            description: "Where Studio downloads plugins, templates and build tooling from.",
        },
        agent: {
            label: "Agent access",
            description: "Let AI agents connect to Studio over MCP and work on the open project.",
        },
        data: {
            label: "Data",
            description: "Cached files, resetting preferences, and moving them between machines.",
        },
    },
    // Individual settings - keyed by the setting they localize.
    items: {
        language: {
            label: "Language",
            description: "Display language for the Studio interface.",
        },
        developerMode: {
            label: "Developer options",
            description: "Right-click menus gain a section for copying the ID of the item clicked, and the blueprint add-node menu shows each node's type ID.",
        },
        screenEffectThreads: {
            label: "Threads for screen effects",
            description: "How many threads draw frames while the encoder runs. Automatic reads this machine.",
            options: {
                auto: "Automatic",
            },
        },
        screenEffectQuality: {
            label: "Screen effects in Dev Mode",
            description: "Previews and builds only accept the final quality, so choosing draft bakes every effect twice: once now, once the first time you run.",
            options: {
                draft: "Draft",
                final: "Final quality",
            },
        },
        confirmQuit: {
            label: "Confirm before quitting with ⌘Q",
            description: "⌘Q quits when it is pressed twice in a row. A single press does nothing.",
        },
        themeMode: {
            label: "Theme",
            description: "Color theme for the Studio interface.",
            options: {
                auto: "Follow system",
                light: "Light",
                dark: "Dark",
            },
        },
        windowIcon: {
            label: "App icon",
            description: "The icon Studio shows on the taskbar and in the notification area. Desktop and Start menu shortcuts keep the installed icon.",
            descriptionMac: "The icon in the Dock while Studio is running. Finder and Launchpad keep the installed icon.",
            options: {
                narra: "Narra",
                leafWhite: "Leaf on white",
                leaf: "Leaf",
            },
            unsupportedPlatform: "Not available on this operating system.",
        },
        accentColor: {
            label: "Accent color",
            description: "Color used for selection, focus rings, and primary buttons.",
            options: {
                teal: "Leaf teal",
                sky: "Sky",
                indigo: "Indigo",
                rose: "Rose",
                slate: "Slate",
            },
        },
        uiFontFamily: {
            label: "Interface font",
            description: "Typeface used for the Studio interface. Any font installed on this computer can be chosen.",
            // Shares the story editor font's option labels — same four preset ids, same four words.
        },
        tooltipDelay: {
            label: "Tooltip delay",
            description: "How long the pointer rests on a control before its tooltip appears. Within a toolbar the wait applies to the first tooltip only.",
        },
        reduceMotion: {
            label: "Reduce motion",
            description: "Turn off animated transitions in the Studio interface. The game's own animations are unaffected.",
        },
        zoomPercent: {
            label: "Interface zoom",
            description: "Zoom level of the Studio interface ({min}%-{max}%).",
        },
        editorFontSize: {
            label: "Story editor font size",
            description: "Font size for story text in the scene editor ({min}-{max}).",
        },
        editorFontFamily: {
            label: "Story editor font",
            description: "Typeface used for story text in the scene editor. Any font installed on this computer can be chosen.",
            // Keys are camelCase; the stored ids they map to are the display strings in
            // editorFontOptions.ts, which older global.json files already hold.
            options: {
                default: "Default",
                sansSerif: "Sans serif",
                serif: "Serif",
                monospace: "Monospace",
            },
        },
        maxActiveEditors: {
            label: "Maximum active editors",
            description:
                "How many editor tabs stay loaded at once, keeping their scroll position and focus ({min}-{max}). The rest reload when reopened.",
        },
        blueprintDragConnectExecOutput: {
            label: "Drag from execution output pins to create nodes",
            description: "Drop on empty canvas to pick a node; it is wired in after that pin.",
        },
        blueprintDragConnectDataOutput: {
            label: "Drag from data output pins to create nodes",
            description: "Drop on empty canvas to pick a node; only nodes that accept that value type are listed.",
        },
        blueprintDragConnectInput: {
            label: "Drag from input pins to create nodes",
            description: "Drop on empty canvas to pick a node; its output is wired into that pin.",
        },
        slashAtAlias: {
            label: "Use “@” to open the action creator",
            description: "Avoids the clash between / and 、 in Chinese input methods.",
        },
        localizedCommands: {
            label: "Show story commands in the interface language",
            description:
                "Turn this off to keep the action creator's command names, parameter names and values in English. Their English spellings work either way.",
        },
        hideParamNames: {
            label: "Commands show only parameter values",
            description: "A more compact reading of the commands in a row.",
        },
        storyRowHighlight: {
            label: "Highlight story rows",
            description: "Give one kind of row a background tint, so it separates from the rest.",
            options: {
                none: "No highlight",
                script: "Highlight spoken lines",
                command: "Highlight commands",
            },
        },
        characterListGrouping: {
            label: "Character lists",
            description: "How the cast is arranged where a character is picked.",
            options: {
                grouped: "Group by cast group",
                all: "Show all characters",
            },
        },
        groupSubmenus: {
            label: "Show groups as submenus",
            description: "In candidate menus, each character group and asset folder is one entry whose contents open in a column beside it.",
        },
        dictionaries: {
            label: "Spelling dictionaries",
        },
        spellcheckLanguage: {
            label: "Spellcheck language",
            description: "Marks misspellings in the story script. Translations are never checked.",
            /**
             * Shown in place of the description while no dictionary covers the project's own
             * language. A statement of what is true, not an error.
             */
            noDictionary: "No spelling dictionary is installed for this project's language.",
            options: {
                followProject: "Follow the project's language",
                off: "Do not check spelling",
            },
        },
        detachedEditorOnClose: {
            label: "When a detached editor window closes",
            description: "An editor opened in its own window either returns to the workspace or closes with the window.",
            options: {
                restoreTab: "Return it to the workspace",
                close: "Close the editor",
            },
        },
        editorLineNumbers: {
            label: "Show line numbers",
            description: "In the built-in text editor, for files opened from the asset library.",
        },
        editorSoftWrap: {
            label: "Wrap long lines",
            description: "Wrap instead of scrolling sideways in the built-in text editor.",
        },
        recentProjectsLimit: {
            label: "Recent projects to remember",
            description: "How many projects the home screen and the Open Recent menu keep.",
        },
        electronMirror: {
            label: "Electron download mirror",
            description: "Mirror for downloading Electron.",
        },
        electronBuilderBinariesMirror: {
            label: "Build tooling mirror",
            description:
                "Mirror for the installer tooling a build downloads (NSIS, AppImage, code-signing helpers).",
        },
        zigMirror: {
            label: "Compiler toolchain mirror",
            description: "Mirror for the compiler toolchain a build downloads.",
        },
        downloadRewrites: {
            label: "Download address rewrites",
        },
        useSystemProxy: {
            label: "Use system proxy settings",
            description: "Studio downloads connect through the proxy set in the operating system.",
        },
        storeSource: {
            label: "Store download source",
            description: "Where the plugin store, the template store and spelling dictionaries are downloaded from. Automatic connects to GitHub and GitCode at once and uses the first to respond.",
            options: {
                auto: "Automatic",
                gitcode: "GitCode (mainland China)",
                custom: "Custom",
            },
            customOnly: "Used when the store download source is Custom.",
        },
        pluginRegistryUrl: {
            label: "Plugin registry URL",
            description: "Where the plugin store looks for its index.",
        },
        uiTemplateRegistryUrl: {
            label: "UI template registry URL",
            description: "Where the template store looks for its index.",
        },
        autoSnapshotEnabled: {
            label: "Automatic scene snapshots",
            description: "Keeps a copy of every changed scene at a regular interval, shown in the Scene History panel.",
        },
        autoSnapshotInterval: {
            label: "Automatic snapshot interval",
            description: "How long after the first unrecorded change a snapshot is taken.",
        },
        autoSnapshotKeep: {
            label: "Recent automatic snapshots kept",
            description: "Per scene. Older automatic snapshots are thinned to one a day for two weeks; manual snapshots are never removed.",
        },
        checkpointInterval: {
            label: "Automatic checkpoint interval",
            description:
                "How long to wait before recording a checkpoint, and only when something changed. Set to 0 to turn them off.",
        },
        checkpointOnClose: {
            label: "Record a checkpoint when a workspace closes",
            description: "Records on closing the window, independent of the interval above.",
        },
        quitCheckpointTimeout: {
            label: "Checkpoint deadline when quitting",
            description:
                "How long quitting waits for the checkpoints of every open project; a project that takes longer is left unrecorded. Set to 0 to record none when quitting.",
        },
        projectDefaultAuthor: {
            label: "Default author for new projects",
            description: "Fills the author field when a project is created; left empty, the field starts blank. Existing projects keep what they were given.",
        },
        versionControlAuthor: {
            label: "Author name",
            description: "Recorded on projects that are not connected to a server. Leave empty to record NarraLeaf Studio instead.",
        },
        versionControlAuthorEmail: {
            label: "Author email",
            description: "Recorded next to the author name, as \"Name <email>\", on projects that are not connected to a server. Leave empty to record no address.",
        },
        confirmBeforeClose: {
            label: "Confirm before closing a workspace",
            description: "Ask for confirmation when a workspace window is closed.",
        },
        closeShowsLauncher: {
            label: "Show the launcher after closing a workspace",
            description: "Turn this off to keep NarraLeaf Studio running in the background with no window open.",
        },
        reopenLastProject: {
            label: "Reopen the last project on startup",
            description: "Open the project the last session was in, instead of starting on the launcher.",
        },
        maximizeOnOpen: {
            label: "Open workspaces maximized",
            description: "Fill the screen when a workspace window opens. Switching project keeps the frame of the window it replaces.",
        },
        dashboardOnOpen: {
            label: "Show the project dashboard by default",
            description: "Applies to projects with no setting of their own. Each project can override it.",
        },
        clearAllStats: {
            label: "Clear all statistics data",
            description:
                "Erase the writing history, active time, and build history of every project. Counts read from the projects are unaffected.",
            action: "Clear",
            confirm: "Clear everything",
        },
        statusBarVisible: {
            label: "Show status bar",
            description: "The strip along the bottom of the workspace.",
        },
        menuBarMode: {
            label: "Main menu",
            description: "Where the File, Help and panel menus live in the title bar.",
            unsupportedPlatform: "On macOS these menus are on the system menu bar.",
        },
        teamAvatarVisible: {
            label: "Show Team avatar",
            description: "Your Team account in the title bar, while a project is connected to a Team server.",
            noServer: "Available once you are signed in to a Team server.",
        },
        teamLatencyVisible: {
            label: "Show Team server latency",
            description: "The round trip to the Team server, beside its name in the status bar.",
        },
        titleBarSearchVisible: {
            label: "Show title bar search box",
            description: "The search box in the middle of the title bar.",
        },
        backgroundImage: {
            label: "Custom background image",
            description: "Show an image behind the workspace.",
            action: "Configure…",
            needsWorkspace: "Open a workspace to configure the background image.",
        },
        keybindings: {
            label: "Keyboard shortcuts",
        },
        agentAccess: {
            label: "MCP endpoint",
        },
        agentFollow: {
            label: "Follow the agent's edits",
            description: "Open each page, scene or blueprint an agent changes, bring it to the front and outline the change.",
        },
        projectTrust: {
            label: "Trusted projects",
            description: "Projects that Studio did not create, and whether they may run.",
        },
        cacheInventory: {
            label: "Cached files",
        },
        openLogsFolder: {
            label: "Studio's log files",
            description: "The record Studio writes as it runs. Opens the folder in the file manager.",
            action: "Open folder",
        },
        servers: {
            label: "Servers",
        },
        teamMachineLabel: {
            label: "This machine's name",
            description: "Shown to collaborators beside your account. Leave empty to use the host name.",
        },
        teamProjectsPlacement: {
            label: "Team projects",
            description: "Where the launcher lists the projects on your Team server",
            options: {
                projects: "In the project list",
                team: "On the Team page",
            },
        },
        settingsTransfer: {
            label: "Move settings between machines",
        },
        resetWorkspaceLayout: {
            label: "Reset the workspace layout",
            description:
                "Return the panels, sidebars and open editor tabs to their initial state. Projects are not modified.",
            action: "Reset",
            confirm: "Reset the layout",
        },
        resetAllPreferences: {
            label: "Reset all settings",
            description:
                "Return every setting to its default. Projects, their history and the statistics are not modified.",
            action: "Reset",
            confirm: "Reset everything",
        },
    },
    // The Data panel's own chrome.
    /**
     * Servers this installation is signed in to.
     *
     * A server is added here and nowhere else. The words avoid "log in" and "account
     * details": what is pasted is a token somebody issued, and the panel says so once
     * rather than explaining it beside every field.
     */
    /**
     * The dictionary cache panel. Nothing here reaches the network until it is asked to: the index
     * is remote, so browsing it is a press, and each download is a second press against a size and
     * a licence the author has been shown.
     */
    dictionaries: {
        loading: "Loading…",
        remove: "Remove",
        browse: "Browse dictionaries",
        refresh: "Refresh",
        browsing: "Loading…",
        download: "Download",
        /** Same button on a language already installed under an older digest. */
        update: "Update",
        downloading: "Downloading…",
        failed: "The dictionary list could not be retrieved. Check the network policy in Settings.",
        removeFailed: "The dictionary could not be removed. Try again.",
        installed: {
            title: "Installed",
            emptyTitle: "No dictionaries installed",
        },
        available: {
            title: "Available to download",
            prompt: "The dictionary list has not been retrieved.",
            none: "All available dictionaries are installed.",
        },
    },
    servers: {
        empty: "No servers have been added.",
        openAdd: "Add a server",
        add: "Add",
        adding: "Adding…",
        cancel: "Cancel",
        continue: "Continue",
        checking: "Checking…",
        done: "Done",
        signOut: "Sign out",
        // Under each server: the projects that use its sign-in, which are the ones signing out
        // here signs out of that server.
        usedBy: "Used by {projects}",
        unused: "No project uses this sign-in.",
        // Not while a project that uses this server is open: server settings change between projects.
        signOutBlocked: "Close the projects that use this server first: {projects}",
        signOutConfirm: "Sign out",
        signOutWarning: "{projects} will stop syncing with this server until you sign in again.",
        signOutWarningUnused: "You will have to sign in again to use this server.",
        signOutFailed: "Could not sign out. Try again.",
        signIn: "Sign in",
        signingIn: "Signing in…",
        // The one thing an author is handed. Every other address is behind it, including
        // the `lore://` remote, which is stored and never named to anybody.
        addressLabel: "Server address",
        addressPlaceholder: "nlteam://studio.example.lan:54080",
        // What the address turned out to be, on the step that asks who you are there. It
        // names the server rather than narrating the request that found it: the reader is
        // deciding whether this is the one they meant, not reading a log of the attempt.
        reached: "The server at {address} is {name}.",
        changeAddress: "Change address",
        replaces: "This computer is already signed in here as {name}. Signing in replaces that account.",
        // "Access token" rather than "password": it is not one, and it cannot be chosen,
        // remembered or reset by the person pasting it.
        tokenLabel: "Access token",
        tokenPlaceholder: "Paste the access token",
        hint: "The access token is issued by the server's administrator.",
        // The other half of the identity step, on a server that accepts one. A person
        // handed a username and a password is never asked to learn what a token is.
        usernameLabel: "Username",
        passwordLabel: "Password",
        useToken: "Use an access token instead",
        usePassword: "Use a username and password instead",
        useBrowser: "Sign in with the browser instead",
        useDevice: "Sign in with a device code instead",
        otherMethods: "Other sign-in options",
        browserCallback: {
            done: "I've finished signing in",
            label: "Callback address",
            hint: "If the browser didn't come back here, copy the full address from its address bar and paste it here",
            mismatch: "That address isn't the callback for this sign-in",
            gone: "This sign-in has ended. Sign in again",
        },
        browserLead: "{name}'s sign-in page opens in your browser. Sign in and allow Studio, and you come back here.",
        browserSignIn: "Sign in with browser",
        browserWaiting: "Finish signing in in your browser…",
        deviceLead: "For when the browser cannot come back to Studio (a remote desktop, a browser on another device). You get a code to type into {name}'s page, then allow Studio.",
        deviceSignIn: "Get a device code",
        deviceWaiting: "Waiting for you to approve in the browser…",
        deviceCode: "Type this code at {url}:",
        deviceOpened: "Studio tried to open that page in your browser; you can also open it by hand on any device.",
        browserProblems: {
            denied: "The sign-in was denied in the browser.",
            timeout: "The browser sign-in took too long. Try again.",
            refused: "The server did not accept this sign-in. Try again.",
            unreachable: "The server could not be reached.",
            unknown: "The browser sign-in did not finish.",
        },
        // ONE sentence for every refusal, because the server sends one: an unknown
        // username, a wrong password, a disabled account and a service account are the
        // same answer on the wire, and copy that told them apart would be telling a
        // stranger which usernames exist.
        signInRefused: "The server did not accept that username and password.",
        signInUnavailable: "This installation cannot sign in with a password.",
        codeLabel: "Code",
        codeLead: "This account also signs in with the 6-digit code from its authenticator app.",
        signInBadCode: "That code is not right. Enter the one your authenticator shows now.",
        signInNeedsEnrollment: "This server requires two-step sign-in. Set it up under Security in the web console, then sign in here.",
        // The server answered but issues no accounts, and an account is what Studio stores.
        // Said rather than hidden: the absence of an entry afterwards is otherwise
        // indistinguishable from a failure.
        noAccount: "{name} issues no accounts, so it cannot be added. Ask its administrator for one.",
        // The closing step. Facts about what was joined and nothing else: no
        // congratulation, and no count for a server that would not give one.
        joined: {
            title: "Server added",
            signedInAs: "Signed in as {name}",
            projects: {
                one: "{count} project",
                other: "{count} projects",
            },
        },
        // What reaching an address came to, before anything has been added. Separate from
        // `problems`, which are refusals of a token by a server already reached.
        probe: {
            unreachable: "Nothing answered at that address.",
            notAServer: "The server at that address is not a NarraLeaf Team server.",
            notAnAddress: "That is not a server address. A server address begins with nlteam://.",
            untrusted: "The server at that address was not trusted.",
            failed: "That address could not be checked.",
        },
        problems: {
            scheme: "A sign-in address has to start with https:// or ucs-auth://.",
            token: "That is not a token this server issued.",
            // Neither names a field any more: both addresses come from the server's own
            // answer, so there is nothing here for a reader to correct.
            address: "This token does not say where to sign in.",
            server: "This token does not name a server.",
            certificate: "This machine does not trust the certificate presented at that address.",
            unreachable: "Nothing answered at that address.",
            refused: "The server refused this token. It may have expired or been revoked.",
            unknown: "The server could not be added.",
        },
    },
    // The agent access panel (`AgentAccessPanel`).
    agent: {
        loading: "Reading…",
        enable: "Allow agents to connect",
        enableHint: "Serves an MCP endpoint on this computer for AI agents such as Claude Code and opencode.",
        allowWrites: "Allow agents to change projects",
        allowWritesHint: "When off, agents can read projects but every change they try is refused.",
        fullAccess: "Allow agents full access",
        fullAccessHint: "Agents may change projects and read any folder without asking, except Studio's own folders, the home folder as a whole and drive roots.",
        enableSetByLaunch: "Set by --agent when Studio starts in development.",
        port: "Endpoint port",
        portSetByLaunch: "Set by --agent-port when Studio starts in development.",
        portHint: "Takes effect at once. Copy the connection configuration again for clients set up before.",
        portInvalid: "Enter a port from {min} to {max}.",
        portInUse: "Port {port} is in use by another program.",
        portReserved: "Port {port} is reserved by the system.",
        endpoint: "Endpoint address",
        running: "Listening.",
        portMoved: "The endpoint moved to port {port}. Copy the connection configuration again for clients set up before.",
        copyAddress: "Copy address",
        stopped: "Not running.",
        failed: "Could not start: {message}",
        token: "Access token",
        tokenHint: "Every request must carry it. It is part of the copied configuration.",
        copyToken: "Copy token",
        regenerate: "Regenerate access token",
        regenerateHint: "Clients set up with the current token stop being let in.",
        regenerateAction: "Regenerate",
        copied: "Copied",
        importRoots: "Folders agents may import from",
        importRootsHint: "Agents can always import files from inside the project. When an agent needs another folder, Studio asks you and adds it here.",
        importRootsEmpty: "No other folders.",
        addFolder: "Add folder…",
        removeFolder: "Remove",
        pluginTools: "Plugin tools",
        pluginToolsHint: "Tools the enabled plugins offer agents. A plugin switched off here has its tools hidden from agents and their calls refused.",
        pluginToolsEmpty: "No enabled plugin offers agent tools.",
        pluginToolsCount: "{tools} tools, {writes} of which can change the project",
        pluginToolsAllow: "Allow the agent tools of {plugin}",
        /**
         * Connecting one agent application (`AgentClientGuide`), in Settings and in first-run setup's
         * agent access screen: which application it is, the configuration that points it at Studio,
         * and how it gets the Agent Skill. Product names are not translated and live in
         * `@shared/agent/clients`.
         */
        guide: {
            app: "Agent application",
            appHint: "The connection configuration and Agent Skill below are for this application.",
            /** The catch-all row, for any other MCP client. */
            other: "Other",
            connection: "Connection configuration",
            /** Under the connection while the endpoint is off; names the switch above by its label. */
            offHint: "Available once \"Allow agents to connect\" is on.",
            runCommand: "Run in a terminal.",
            mergeInto: "Merge into {file}.",
            // Claude's own menu names, as Claude shows them.
            claudeDesktop: "Merge into claude_desktop_config.json (Settings ▸ Developer ▸ Edit Config in Claude), then restart Claude.",
            otherClient: "Streamable HTTP. Enter this address and header in the client's MCP settings.",
            skill: "Agent Skill",
            skillFolder: "Installs into {path}. Other skills there are kept.",
            skillInstall: "Install Agent Skill",
            skillReinstall: "Reinstall",
            skillInstalled: "Installed in {path}.",
            skillUpload: "Saves a zip file to upload in Claude under Settings ▸ Capabilities ▸ Skills.",
            skillSave: "Save zip file…",
            skillSaved: "Saved to {path}.",
            skillServed: "Other applications read the same guide from Studio's MCP server.",
            skillExport: "Export Agent Skill…",
            skillExported: "Exported to {path}.",
            copyFailed: "The connection configuration could not be copied: {error}",
            installFailed: "The Agent Skill could not be installed: {error}",
            saveFailed: "The Agent Skill could not be saved: {error}",
            exportFailed: "The Agent Skill could not be exported: {error}",
        },
    },
    data: {
        projectTrust: {
            loading: "Reading…",
            empty: "No projects.",
            waiting: "Waiting for a decision",
            granted: "Trusted",
            trust: "Trust",
            revoke: "Revoke",
            delete: "Remove from list",
            revokeConfirm: "Confirm revoke",
            deleteConfirm: "Confirm remove",
            failed: "Failed. Try again",
            loadFailed: "Couldn't read the list of trusted projects",
            deleteCovered: "Inside a trusted project and cannot be removed",
            reloadNote: "A project that is open reloads when its trust changes.",
            origin: {
                package: "From a package",
                remote: "From a remote source",
                opened: "Opened from a folder",
                created: "Created by Studio",
                recent: "Opened before",
                commandLine: "From the command line",
            },
        },
        cache: {
            measuring: "Measuring…",
            unavailable: "Not available",
            clear: "Clear",
            clearAll: "Clear all",
            clearAllConfirm: "Clear {size}",
            clearFailed: "Couldn't clear the caches. Some files may be in use",
            refresh: "Measure again",
            freed: "Freed {size}.",
            buckets: {
                electronBuilder: {
                    label: "Game build tooling",
                    description: "Electron and the installer tools downloaded for a build.",
                },
                buildDependencies: {
                    label: "Plugin build files",
                    description: "Archives that plugins download to include in a built game.",
                },
                toolchains: {
                    label: "Compiler toolchains",
                    description: "Compilers downloaded for a build. Downloaded again the next time a build needs them.",
                },
                puppetRuntimes: {
                    label: "Model runtime sources",
                    description: "SDK archives unpacked to build a character model runtime. Unpacked again the next time one is built.",
                },
                browser: {
                    label: "Interface cache",
                    description: "Interface state kept between runs to speed up startup.",
                },
                pluginIcons: {
                    label: "Plugin store thumbnails",
                    description: "Downloaded again the next time the store is opened.",
                },
                uiTemplatePosters: {
                    label: "Template store posters",
                    description: "Downloaded again the next time the store is opened.",
                },
                spellcheckDictionaries: {
                    label: "Spelling dictionaries",
                    description: "Word lists downloaded for spellchecking. The project's own terms are not included.",
                },
                optimizedImages: {
                    label: "Re-encoded build images",
                    description: "Images re-encoded for a build. Produced again the next time one runs.",
                },
                compressedMedia: {
                    label: "Re-encoded build media",
                    description: "Audio and video re-encoded for a build. Produced again the next time one runs.",
                },
                psdImports: {
                    label: "PSD import working files",
                    description: "Layer images written while importing a PSD.",
                },
                payloadReaders: {
                    label: "Protected build readers",
                    description: "Readers copied from builds with asset protection to export a patch or DLC. Copied again the next time one is exported.",
                },
                logs: {
                    label: "Logs",
                    description: "The logs an exported diagnostics file is built from.",
                },
            },
        },
    },
    transfer: {
        export: "Export…",
        import: "Import…",
        apply: "Apply",
        exportHint: "Writes the settings to a plain JSON file. The workspace background, the name recorded on commits, recent projects, statistics and window layout stay on this machine.",
        exported: "Saved to {path}",
        imported: {
            one: "Applied {count} setting.",
            other: "Applied {count} settings.",
        },
        exportFailed: "The settings could not be saved.",
        importFailed: "The file could not be read.",
        planSummary: "{change} to change, {same} already the same, {skipped} skipped.",
        skippedUnknown: "{key}: this version of Studio has no such setting",
        skippedInvalid: "{key}: {reason}",
        skippedKept: "{key}: stays as set on this machine",
        team: {
            hint: "Signed in to Team, you can keep these settings on the server and restore them on another computer by signing in to the same account.",
            server: "Team server",
            backup: "Back up to Team",
            backupConfirmTitle: "Back up to {server}?",
            backupConfirmMessage: "Any settings backup this account already has on the server is replaced with this machine's settings.",
            backupConfirmAction: "Replace backup",
            restore: "Restore from Team…",
            backedUp: "Backed up to {server}.",
            nothingKept: "{server} keeps no settings for this account yet.",
            signedOut: "Not signed in to this server, or the sign-in has expired. Sign in again.",
            forbidden: "An administrator has not turned on settings sync for this account.",
            forbiddenUpload: "An administrator lets this account restore its settings but not upload new ones.",
            tooLarge: "The settings are larger than the server keeps.",
            unsupported: "This server's version cannot keep Studio settings yet.",
            unreachable: "The server could not be reached.",
            failed: "The server refused.",
        },
    },
    // The Network panel's own chrome, outside the per-setting labels above.
    network: {
        test: "Test",
        probing: "Checking…",
        probeAnswered: "The address answered with {status}.",
        probeNoAnswer: "No answer: {error}",
        probeFailed: "The check could not be run.",
        rewrites: {
            hint: "Some downloads use an address that comes from a catalogue rather than from the settings above, such as a plugin's package file. A rule here replaces the beginning of those addresses.",
            empty: "No rewrites. Downloads use their original addresses.",
            add: "Add a rule",
            remove: "Remove this rule",
            enabled: "Use this rule",
            fromPlaceholder: "https://github.com/",
            toPlaceholder: "https://your-mirror.example/gh/",
        },
    },
} as const;
