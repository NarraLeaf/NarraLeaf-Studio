/**
 * `help` - the in-Studio topic set, plus the chrome of the surfaces that show it.
 *
 * Copy rules live in `docs/help-system.md` and are not optional here: a topic says what will
 * happen and what the author will see, never how Studio does it or why it was built that way.
 * Bodies use the three constructs `helpBody.ts` understands - a paragraph per line, a blank line
 * between paragraphs, and `- ` for a bullet. Nothing else renders.
 *
 * Keep bodies under about eight lines. A topic that wants a heading is two topics; join them with
 * `related` in `helpTopics.ts` instead.
 */
export const help = {
    /** Left column of the browser, and the grouping in the palette. */
    sections: {
        start: "Getting around",
        story: "Story",
        content: "Content",
        interface: "Game interface",
        quality: "Checks",
        version: "Versions",
        ship: "Shipping",
        checks: "Check rules",
    },
    /** Chrome shared by the popover and the browser. */
    ui: {
        title: "Help",
        open: "Help",
        openTopic: "Help: {title}",
        searchPlaceholder: "Search help",
        noResults: "No topic matches",
        allTopics: "All topics",
        enlarge: "Enlarge the recording: {title}",
        enlargeTip: "Click to enlarge",
        related: "See also",
        shortcuts: "Shortcuts",
        learnMore: "Open the full page",
        close: "Close",
        // The popover's back arrow. Names its destination rather than saying "Back", because the
        // one thing worth knowing before pressing it is which topic you land on.
        backTo: "Back to {title}",
        // The browser's second list, below the topics: pages that are deliberately not bundled.
        resources: "On the web",
        // Shown in the reader before a topic is picked.
        pickTopic: "Pick a topic",
    },
    /**
     * Names for the pages under "On the web". They are catalog entries and not strings in
     * `helpResources.ts` because they are shown to the reader like everything else here: hard-coded
     * Chinese titles sat untranslated under English section headings for anyone reading in English.
     * Proper nouns stay as they are - "NarraLeaf" and "GitHub" are not words to translate.
     */
    resourceTitles: {
        docs: "Studio documentation",
        site: "NarraLeaf website",
        github: "GitHub organization",
        engine: "narraleaf-react, the engine",
    },
    topics: {
        // First in the list, so it is what the browser opens on and what `F1` reaches when
        // nothing under the pointer has a topic of its own.
        gettingHelp: {
            title: "Getting help",
            body:
                "Press F1 for help on whatever has focus, or whatever the pointer is over. The topic "
                + "opens beside it and closes on Escape.\n"
                + "\n"
                + "Dialogs, the groups on the Project panel, the blueprint editor and the version rail show a "
                + "question mark in their header under the pointer. It opens the topic for that place. Side panels "
                + "show none; press F1 inside the panel instead.\n"
                + "\n"
                + "- See also moves to a related topic, and the back arrow in the header returns to the "
                + "previous one.\n"
                + "- This list holds every topic. The search field above it matches titles and bodies.\n"
                + "- The command palette lists every topic by name under Help.\n"
                + "- Where there is no topic, F1 opens this list.",
        },
        workspaceLayout: {
            title: "Workspace layout",
            body:
                "The rail on the left switches the side panel, among them story, characters, search and assets. "
                + "The middle holds editor tabs, one per open item. The right panel edits the current selection.\n"
                + "\n"
                + "- Panel widths and which panels are open are shared by every project, and stay the same when "
                + "another project is opened.\n"
                + "- Closing a panel keeps its rail icon. Click the icon to reopen the panel.\n"
                + "- The editor area can be split in two, and a tab can be dragged into either half.",
        },
        runModes: {
            title: "Running the game",
            body:
                "Dev Mode opens the game in a Studio window with the debug panels: jump to a story row, "
                + "inspect variables, reload without leaving the editor.\n"
                + "\n"
                + "Preview runs the game in its own window, in the form players receive it, without the "
                + "debug panels.\n"
                + "\n"
                + "Build produces the files delivered to players. Dev Mode and Preview take seconds; a build "
                + "takes minutes.\n"
                + "\n"
                + "- Dev Mode opens the line that is playing in the story editor, from its debug menu.\n"
                + "- Run starts the mode chosen last.\n"
                + "- A project that protects its assets has Preview as shipped in the Run menu. Off, a "
                + "preview and a test run use the project's files directly and start in about a second.\n"
                + "- Turn it on before a release. A preview and a test run then hold their content "
                + "exactly as the delivered game does, and the preview window title says so.\n"
                + "- Preview and Build are unavailable while the project is frozen. Dev Mode still runs, and "
                + "while an old version is open it runs that version.",
        },
        keyboard: {
            title: "Keyboard and Mouse",
            body:
                "Shortcuts and Mouse Actions lists every shortcut and mouse action in Studio, grouped by editor, "
                + "including those that apply only while a particular editor is open. What works in the focused "
                + "editor or panel is listed first.\n"
                + "\n"
                + "- The search box filters the list by name, key or group.\n"
                + "- Every shortcut can be changed in Settings, under Shortcuts. Mouse actions, and the few keys "
                + "that Settings does not list, are fixed.\n"
                + "- A changed shortcut is updated in the sheet, the menus and the command palette.",
        },
        search: {
            title: "Search",
            body:
                "The Search panel and the search box in the title bar search the whole project: the names of "
                + "scenes, stories, characters, screens, blueprints, assets and variables, and story text, interface "
                + "text, translation keys and blueprint nodes. Every result states where it is, and selecting one opens that place.\n"
                + "\n"
                + "- Name matches rank above matches inside a document.\n"
                + "- Interface text is searched in the project's source language. Selecting it opens the page or "
                + "component with the widget selected. Sample text is marked Sample text after its place.\n"
                + "- The Search panel can replace story text across the whole project.\n"
                + "- Undo in the Search panel takes back its last replace in every scene that replace changed. A scene "
                + "edited after the replace keeps it, and a notice names the scene. Undo in a scene takes back the "
                + "replace in that scene alone.\n"
                + "- In the search and replace boxes, Undo applies to that box's own text.\n"
                + "- In the title bar's search box, a query that starts with > finds commands by name.\n"
                + "- Quick Open opens scenes, characters, screens, assets and blueprints by name.",
        },
        newProject: {
            title: "Adding a project",
            body:
                "The launcher adds a project three ways: New project, Import .nlspkg, and Clone from a server.\n"
                + "\n"
                + "- A new project needs a template, a project name, an app ID, a location and a stage size. The "
                + "app ID cannot be changed once the project exists.\n"
                + "- The location must be an empty folder. A folder that does not exist yet is created with the "
                + "project.\n"
                + "- A project cloned from a server stays connected to it, and the local copy is editable.\n"
                + "- The Empty template holds the project structure only. The Skeleton template is a short story "
                + "that runs as delivered: three scenes, one choice, and splash, title, extra, save, load, config "
                + "and backlog screens with their blueprints already wired.\n"
                + "- A template with a sample lists it under Sample content. Unticked parts are left out of the "
                + "new project; the screens always come in.\n"
                + "- The launcher also lists the team projects on a signed-in Team server, in the project list or "
                + "on the Team page as set in Settings. One that is not on this machine yet is cloned from its "
                + "row.",
        },
        undo: {
            title: "Undo and redo",
            body:
                "Undo reverses the last change, in the editor that made it. The editor with focus performs it. "
                + "With focus outside every editor, the workspace performs it.\n"
                + "\n"
                + "- Each editor keeps its own steps, so switching tabs does not merge them.\n"
                + "- Undo and redo are also in the Edit menu.\n"
                + "- Undo covers changes inside the project. Files written to disk, build output and submitted "
                + "versions are outside its range.\n"
                + "- A closed tab can be reopened.",
        },
        studioSettings: {
            title: "Studio settings",
            body:
                "Settings belong to Studio on this machine, not to a project. Opening another project leaves "
                + "them unchanged, and a project given to someone else does not carry them.\n"
                + "\n"
                + "- Language, theme, editor text and every shortcut are set here.\n"
                + "- Reset returns one setting, or all of them, to its default value.\n"
                + "- Cached files can be listed and cleared. Cleared files are rebuilt when they are next needed.\n"
                + "- Settings can be exported to a file and imported on another machine. Signed in to Team, they "
                + "can also be backed up to the server and restored on another computer.",
        },
        agents: {
            title: "AI agents",
            body:
                "Studio can serve an MCP endpoint on this computer so that an AI agent, such as Claude Code or "
                + "opencode, edits the open project directly and its changes appear in the editors at once. It is "
                + "off until Allow agents to connect is switched on under Agent access in Settings.\n"
                + "\n"
                + "- With Allow agents to change projects off, an agent can read projects and every change it "
                + "tries is refused.\n"
                + "- Each change an agent makes is one undo step.\n"
                + "- While an agent edits the story or the interface, that editor is read-only for the author. "
                + "Read-write, on the notice at the top of the editor, switches it back. The lock lifts after "
                + "five minutes without a call from the agent.\n"
                + "- An agent imports files from inside the project. Another folder needs approval, unless full "
                + "access is allowed.\n"
                + "- An agent can play-test in Dev Mode. Running the game meanwhile hands Dev Mode back to the "
                + "author and pauses the agent.\n"
                + "- The Agent menu pauses and resumes the agent, and Agent log lists its calls.\n"
                + "- The Agent Skill describes NarraLeaf projects to an agent. It is installed or exported on the "
                + "same settings page.",
        },
        storyScene: {
            title: "Scenes and rows",
            body:
                "A scene is a list of rows. A row is one line of dialogue, one piece of narration, or one command.\n"
                + "\n"
                + "Typing writes a line. Typing a slash at the start of a row selects a command instead.\n"
                + "\n"
                + "- The right panel edits the selected row.\n"
                + "- F2, or Edit as text in a row's menu, opens a command row as its command line with the caret at the end. "
                + "Enter commits the line as a newly typed one; Escape leaves the row unchanged.\n"
                + "- Rows can be moved, duplicated, indented and deleted from the keyboard.\n"
                + "- On an empty row, a ・, ／ or ＃ confirmed from an input method becomes / or #. Escape straight after restores the character.\n"
                + "- The live preview shows the stage at the selected row. Clicking it selects the next row the "
                + "game waits at: a line or a menu. On a menu, clicking an option selects the first line of that option.\n"
                + "- A click on a line the live preview is still typing shows the whole line first. With Skip typing "
                + "animation turned on at the top of the live preview, every line appears in full at once.\n"
                + "- In picture-in-picture, the live preview stays on screen over the other editors and shows the scene "
                + "of the scene editor used last.\n"
                + "- Edits to the Game UI appear in the live preview as they are made.\n"
                + "- Layers, at the top of the live preview, shows the scene's layers. The list on the left runs front to back, "
                + "and layers at the same distance form one level. Distance is measured from the base layer, which holds everything not placed on another layer and is at 1: "
                + "larger values are farther away and move less with the camera, and at ∞ a layer stays still. Click a level's "
                + "value to type a distance. Drag a row onto another level to join it, or between two levels to make a new one; "
                + "drag the name on a layer to change its distance, and close to another level it joins that level. The small view "
                + "in the corner shows the camera moving. The Layers button in the scene's title bar opens the same view, and /layer name adds a layer "
                + "to the scene.\n"
                + "- The small view in the corner of Layers grows while the pointer is on it: the camera follows the pointer, scrolling zooms, "
                + "and it settles back when the pointer leaves. With a camera row that sets the camera's position selected, it starts from that row's shot.\n"
                + "- The ▶ on a row, Play from this row, runs the scene in Dev Mode starting at that row.",
        },
        storyCommands: {
            title: "Commands",
            body:
                "Commands are the rows that are not speech: show a background, move a character, play a sound, "
                + "set a variable, branch.\n"
                + "\n"
                + "The Actions panel beside the editor lists every command, the values each one accepts, and a "
                + "working example.\n"
                + "\n"
                + "- The panel spells commands the way they are typed. With the editor in Chinese the Chinese "
                + "spellings parse, and the English spellings remain valid.\n"
                + "- The star beside a command adds it to Starred. Starred commands are listed first in the “/” menu.\n"
                + "- Abbreviations of your own are set on a command's page in the panel. An abbreviation followed by a "
                + "space is replaced with the command, so rows never contain it.\n"
                + "- A row with a required value missing cannot be committed.",
        },
        customStoryCommands: {
            title: "Custom commands",
            body:
                "A custom command saves a few command rows under a name, typed in the story editor like a built-in command, for example @Shake Anyo strength=10.\n"
                + "\n"
                + "- Create one on the Custom Commands page, under the … menu of the left sidebar, or select rows in the story editor and choose Save as custom command.\n"
                + "- Write <name> where a value goes to declare a parameter, for example xoffset=<strength>; -<strength> uses its negative and <strength=5> sets a default.\n"
                + "- A parameter takes the type of the place it is written in: a number keeps its unit and range, an option keeps its choices, a character place takes characters only.\n"
                + "- A parameter without a default is required; a row that leaves it out is shown as a draft.\n"
                + "- Editing a command changes every row that calls it; renaming it leaves those rows working.\n"
                + "- A command can hold stage, sound, wait and variable commands and call other custom commands; dialogue, jumps and flow commands are not allowed.\n"
                + "\n"
                + "Copy as text and Export to file carry the commands it calls as well. Import them in another project from the clipboard or a file; a name that is taken gets a number.\n"
                + "\n"
                + "A row whose command is deleted, misses a required parameter or calls itself plays nothing, and the project check reports it.",
        },
        storyVariables: {
            title: "Variables",
            body:
                "Three scopes, differing in how long a value is kept:\n"
                + "\n"
                + "- Scene: belongs to one scene, and returns to its default each time the scene is entered. It is "
                + "stored in the save.\n"
                + "- Saved: belongs to one save, and returns to its default when a new game starts.\n"
                + "- Persistent: belongs to no save, and is kept across saves and restarts. Blueprints read and "
                + "write it too.\n"
                + "\n"
                + "A scene variable is declared in the scene it belongs to, as a row like any other. Saved and "
                + "persistent variables are declared once for the whole project, in the Variables panel, and any "
                + "scene and any blueprint can then use them. Both must hold a value that can be written to a save.",
        },
        renameRefactor: {
            title: "Rename and find references",
            body:
                "Rename a variable, a label, a scene or a character together with every place that names it. "
                + "Open it from the right-click menu of a Variables panel row, a story row, a scene in the Story panel or a character in the Characters panel.\n"
                + "\n"
                + "The preview lists each change by scene, with the text before and after. Untick a change to leave it as it is. "
                + "Rename writes every ticked change at once, and one undo takes all of them back.\n"
                + "\n"
                + "What is rewritten:\n"
                + "- the declaration, label, scene or character name\n"
                + "- the name inside expressions: assignments, conditions, loop conditions, option conditions and inline values\n"
                + "- goto rows that jump to a renamed label\n"
                + "- for a character, lines that speak as its old name without being linked to it\n"
                + "\n"
                + "Rows that point at a variable, a scene or a character by id, and blueprint nodes, follow the rename without being rewritten; the preview lists them separately. "
                + "Translations need no change. A name already in use, or one the expression language reserves, cannot be chosen.\n"
                + "\n"
                + "The arrow beside a variable in the Variables panel lists where it is read and where it is written. Click an entry to go to it.",
        },
        storyFlow: {
            title: "Branches and routes",
            body:
                "The flow view reads the scenes and draws the paths the story can take: which choice leads where, "
                + "which scenes are reachable only through a branch, and where a path ends.\n"
                + "\n"
                + "- A path that ends is not always an ending. It can be a branch with nothing written after it, "
                + "or a return to a scene already visited.",
        },
        storyExpressions: {
            title: "Expressions",
            body:
                "Wherever a command takes a value, it also takes an expression: a comparison, an arithmetic "
                + "operation, a call. The row marks what is wrong as it is typed, and a row whose expression "
                + "does not parse cannot be committed.\n"
                + "\n"
                + "- A bare name is a variable in scope. Prefix it with scene., saved. or persistent. to choose "
                + "the scope.\n"
                + "- visited reports whether a scene has been reached, and picked whether a choice option has been chosen.\n"
                + "- A condition must be a test that evaluates to true or false.",
        },
        storyScript: {
            title: "Editing outside Studio",
            body:
                "A scene can be exported as a text file, edited elsewhere, and imported again.\n"
                + "\n"
                + "Two formats: round-trip carries the scene data and can be imported back; review carries prose "
                + "only, for reading and comparing.\n"
                + "\n"
                + "- The import lists every row it will add, change or remove before writing anything.\n"
                + "- A scene edited in Studio after the export loses those edits on import, and the import states "
                + "this first.",
        },
        storyManuscript: {
            title: "Script documents",
            body:
                "Scripts written in Word, Fountain or a spreadsheet can be imported as scenes, and a story can be "
                + "exported as a script document in PDF or Word.\n"
                + "\n"
                + "Import reads the file, then opens the paste wizard to decide who each speaker is. A heading in "
                + "Word, a scene heading in Fountain or a change in the scene column starts a new scene.\n"
                + "\n"
                + "- For a spreadsheet, choose which columns hold the speaker, the line, a note and the scene.\n"
                + "- Rows without a speaker become narration, and notes become note rows after their line.\n"
                + "- The new scenes are added to the story and can be removed with one undo.\n"
                + "\n"
                + "Export chooses the scenes, the speakers and what else to print. Filtered to one speaker, the "
                + "script holds only that speaker's lines with the lines before them as context.\n"
                + "\n"
                + "- Line IDs are the same IDs the voice recording script uses.",
        },
        storyPaste: {
            title: "Paste as Rows",
            body:
                "Pasting several lines into the story editor opens Paste as Rows first. It splits each line into "
                + "a speaker and its text by the separator it recognised, and previews the rows it will insert.\n"
                + "\n"
                + "- When the guess is wrong, pick another separator above, or Custom to write a regular "
                + "expression. A separator can be named and saved for later pastes.\n"
                + "- Each name found maps to one of four answers: an existing character, New character, Name only, "
                + "or Not a speaker. A Name only row carries the name and no character. A Not a speaker line "
                + "becomes narration exactly as pasted.\n"
                + "- An answer changed for a name is remembered by the project and used again the next time that "
                + "name is pasted. A name left as recognised is recognised again.\n"
                + "- Confirming adds the rows below the current line as one undo step.",
        },
        sceneSnapshot: {
            title: "Playing from a row",
            body:
                "Dev Mode can start at the current row instead of at the beginning of the scene. Nothing before "
                + "that row runs, and the variables it would have set hold the values the project declares for "
                + "them.\n"
                + "\n"
                + "- A snapshot belongs to one scene and gives every variable in its scope a starting value.\n"
                + "- A snapshot is optional. The snapshot list starts with Defaults, which applies none.\n"
                + "- A row start uses the entry selected in the Scene Snapshots panel.\n"
                + "- Snapshots do not affect the finished game.",
        },
        sceneHistory: {
            title: "Scene history and line history",
            body:
                "The Scene History panel lists content snapshots of the current scene. Snapshots are kept on this "
                + "computer, outside version control, and are not part of the finished game.\n"
                + "\n"
                + "- Automatic snapshots: while editing, one per changed scene every 10 minutes.\n"
                + "- Manual snapshots: Save snapshot keeps the current content now. They are never removed automatically.\n"
                + "- Older automatic snapshots are thinned to one a day and kept for two weeks.\n"
                + "- Compare with current lists changed, added and removed lines.\n"
                + "- Restore this snapshot first snapshots the current content, then replaces the lines in the scene. Undo reverts it.\n"
                + "\n"
                + "View line history in a story line's context menu shows the versions that line had in each snapshot.\n"
                + "- Struck-through text exists only in that version; highlighted text exists only in the current one.\n"
                + "- Recent version-control revisions can be searched as well.\n"
                + "- Restore this version changes that line only. Undo reverts it.",
        },
        storyInlineExpression: {
            title: "Expression changes inside a line",
            body:
                "An expression change inserted in a line of dialogue changes the speaking character's portrait when the typewriter reaches it. One line can hold several.\n"
                + "\n"
                + "- While editing a dialogue row, choose Insert expression change on the text toolbar. It is inserted at the caret and its settings open.\n"
                + "- In the settings, choose the portrait or variant. A sound effect can play at the same point.\n"
                + "- With a cross-fade above 0 the new expression fades in. At 0 it changes instantly.\n"
                + "- A change with no cross-fade of its own uses the one set on the previous change in the scene. Changing one changes every later change that uses it, and leaves earlier changes as they are.\n"
                + "- Clear the field, or choose Use the previous change's, to use the previous change's cross-fade again.\n"
                + "\n"
                + "When a line is skipped or shown all at once, every change in it takes effect immediately without the fade, and the portrait ends on the last expression.\n"
                + "Only the speaking character of the row changes, and that character must already be on stage through /show. A build reports a warning otherwise.",
        },
        storyComments: {
            title: "Comments on story rows",
            body:
                "A comment thread belongs to one story row. It holds replies, each with its author and time, and can be marked as resolved or as a to-do.\n"
                + "\n"
                + "- Right-click a row and choose Add comment to start a thread. Press Ctrl+Enter or Cmd+Enter to send.\n"
                + "- A row with a thread shows a speech bubble at its right edge. Click it to read and reply.\n"
                + "- The Comments panel lists every thread by scene. Filter by open, to-do, resolved or author, and click a thread to go to its row.\n"
                + "\n"
                + "Comments are stored in the project and shared through version control. They are not part of the game and are not counted as story text.\n"
                + "Comments are signed with the Team account the project is signed in with, or with the author name set in Settings under Version control.\n"
                + "A thread follows its row when the row is moved. When the row is deleted, the thread is listed under Rows not found in the panel.",
        },
        dictionary: {
            title: "Project dictionary",
            body:
                "The dictionary holds the words this project writes on purpose: character names, place names, "
                + "invented vocabulary. It is part of the project and is available to everyone who opens it.\n"
                + "\n"
                + "An entry is a term, and three fields that may be left empty:\n"
                + "\n"
                + "- Reading: the ruby the term is annotated with.\n"
                + "- Variant spellings: spellings that mean the term but are not how this project writes it.\n"
                + "- Note: what the term is, for whoever reads the list later.\n"
                + "\n"
                + "A term is added in the dictionary panel, or from a story row: select the words and choose Add "
                + "to dictionary, or right-click a marked word.",
        },
        dictionaryMarks: {
            title: "Dictionary marks",
            body:
                "Every spelling in the dictionary is accepted when the source text is checked, terms and variant "
                + "spellings alike.\n"
                + "\n"
                + "Two marks of its own appear in the row being edited. Both are switched on and off for the whole "
                + "project at the foot of the dictionary panel.\n"
                + "\n"
                + "- An amber wave marks a variant spelling. Right-clicking it writes the term instead.\n"
                + "- A dotted line marks a term the dictionary holds a reading for, where the row carries no ruby. "
                + "Right-clicking it applies the reading.\n"
                + "\n"
                + "Check project reads every story for variant spellings and lists each place under the term it "
                + "belongs to. Selecting one opens that row. Readings are left out of it: a term with a reading "
                + "occurs wherever it appears.",
        },
        storyMotion: {
            title: "Story Motion",
            body:
                "A motion is a reusable movement: a character sliding in, a picture fading, the camera pushing "
                + "in on the stage. It is defined once and can be used on any row.\n"
                + "\n"
                + "- The library groups ready-made motions by purpose. Choosing one copies it into the project, "
                + "and the copy can be edited.\n"
                + "- A motion describes how something moves, not what moves. The row names the target.\n"
                + "- Each motion is made for one kind of object (character, image, text, layer or camera) and "
                + "is offered only on rows that move that kind.\n"
                + "- In the bottom panel, double-click a motion to open its editor. Its name, repeats and "
                + "preview pictures are set in the inspector.\n"
                + "- The preview is drawn at the size the game draws, so its timing matches playback.",
        },
        stageTimeline: {
            title: "Stage timeline",
            body:
                "The stage timeline lists the stage after every row of the current scene, in the order the rows run: one lane per supported object, one column per row. The ruler numbers only the rows of dialogue and narration.\n"
                + "\n"
                + "- Lanes cover the background, characters, images and text, ambience effects, the camera, music and sounds. Objects that never appear are not shown.\n"
                + "- A bar means the object is on stage, and a new expression or picture starts a new block. A change that keeps the name, such as a move or a zoom, shows as a diamond on the object it changes.\n"
                + "- Clicking a column moves the editor and the preview to that row. Columns and lanes stretch to fill the panel when it is made wider or taller.\n"
                + "- Each line is as wide as its words, and a row that only acts on the stage keeps a narrow width. The slider at the top zooms the timeline, and Show all row numbers numbers every row on the ruler.\n"
                + "- At a menu the timeline follows the first option. The branch button on the ruler picks another. With the cursor inside an option, the timeline follows that option.\n"
                + "- Conditions are evaluated the way the preview evaluates them. Rows after a jump, an ending or a quit are not shown.\n"
                + "- Hold Ctrl or Command and scroll to zoom the timeline.",
        },
        stagePlacement: {
            title: "Placing objects on the stage",
            body:
                "With the cursor on a row that shows or moves a character or an image, the story preview draws a box around that object. Dragging the box or its corners rewrites the position and size the row states.\n"
                + "\n"
                + "- Drag the box to move the object. Its centre snaps to the middle and thirds of the stage, and its edges snap to the stage edges and the safe area. Hold Shift to keep to one axis, and Cmd or Ctrl to move without snapping. The magnet button in the preview header turns snapping off.\n"
                + "- Drag a corner to resize. The opposite corner stays in place and the proportions are kept. Hold Shift to resize each axis on its own, and Alt to resize about the centre.\n"
                + "- The row is written when the pointer is released, and one drag is one undo step. Esc cancels a drag.\n"
                + "- A row that only hides, changes an expression or plays a motion cannot be placed, and the preview names the reason.",
        },
        assets: {
            title: "Assets",
            body:
                "Everything the game loads is an asset: images, audio and video, data files, fonts and models. "
                + "Studio sorts them into those categories, and groups can be created inside a category.\n"
                + "\n"
                + "- Drop a folder onto the panel to import every supported file in it.\n"
                + "- Replacing an asset's file keeps every reference to it.\n"
                + "- Deleting an asset that is still in use lists its usages first.\n"
                + "- In the bottom panel, the tree on the left opens a folder, and Import and New Group add to the "
                + "folder named above its contents. Double-click a folder to open it.",
        },
        assetSources: {
            title: "Where an asset's file comes from",
            body:
                "An asset holds its own copy of a file. The copy is stored in the project and versioned "
                + "with it, and it was taken in one of two ways.\n"
                + "\n"
                + "- Imported from a file on this machine. The file stays where it is, and Studio does not "
                + "track it. Replace File imports it again after it changes.\n"
                + "- Downloaded from an address. The asset records the address and the time of the "
                + "download, and Check for Updates asks the server whether the copy still matches.\n"
                + "\n"
                + "A build and a fresh clone of the project use the stored copy. Neither needs the file "
                + "it came from, and neither needs a network connection.",
        },
        assetSets: {
            title: "Asset sets",
            body:
                "An asset set is one library entry standing for several files that differ by language or by "
                + "build variant. A field can name the set instead of a file, and the game uses the file "
                + "that matches.\n"
                + "\n"
                + "A set stays in the folder it was created in, and its files are listed inside it rather "
                + "than beside the other files.\n"
                + "\n"
                + "- Select two or more files of one type and choose New Set from Selection. In a folder's "
                + "menu, New Asset Set starts one from files chosen in the dialog.\n"
                + "- The dialog asks what the set varies by, then which file each value uses.\n"
                + "- Choosing a file for a value in the Values list adds that file to the set.\n"
                + "- Dissolve Set removes the set and leaves its files in the folder it stood in. "
                + "Delete removes the set and the files in it. Both first list the places that reference the set.\n"
                + "- Story rows, character appearances and dialog avatars, images, backgrounds and videos in "
                + "the interface, and image and sound fields in blueprints accept a set, and their pickers "
                + "list sets under Asset sets. Font fields accept a file.",
        },
        assetSetAxes: {
            title: "What a set varies by",
            body:
                "A set varies by one of two things, chosen when it is created:\n"
                + "\n"
                + "- Language: every file is in the package, and the game uses the file for the language it "
                + "is running in.\n"
                + "- Variant: the build uses the file for the variant being built, and the other files are "
                + "left out of the package.\n"
                + "\n"
                + "One value is the fallback, and it is the only value that requires a file. A value with no "
                + "file of its own uses the fallback's file. A language that has a fallback language uses "
                + "that language's file first.\n"
                + "\n"
                + "To vary by both, make a second set under one value: select its files, right-click the "
                + "value, and choose New Set from Selection, Here.\n"
                + "\n"
                + "The project check reports a value with no file, and a value that more than one file "
                + "matches. Under Build variants, each variant states which value it takes, and a build "
                + "stops while the variant being built states none.",
        },
        mediaConversion: {
            title: "Converting unplayable files",
            body:
                "Some audio and video files cannot play in a game. When one is imported, Studio offers to "
                + "convert it and states the effect of the conversion.\n"
                + "\n"
                + "- Converting writes a new file into the project. The source file is not modified.\n"
                + "- Some files convert with picture and sound identical to the original.\n"
                + "- Others must be re-encoded, which takes longer and loses some quality.\n"
                + "- A file with no playable content is skipped and listed with the reason.\n"
                + "\n"
                + "Files already in the project are marked in the asset browser, and the mark starts the same "
                + "conversion in place. The file keeps its name, and every reference to it remains valid.\n"
                + "\n"
                + "A build stops while any such file remains in the project, and lists them in the console.",
        },
        characters: {
            title: "Characters",
            body:
                "A character has a name, a color and a set of appearances. An appearance is the character's "
                + "form on stage, and story rows switch between appearances by name.\n"
                + "\n"
                + "- The portrait beside dialogue is generated from a sprite. A character drawn by a runtime "
                + "shows the Default dialog avatar from its properties.\n"
                + "- Auto-frame all dialog avatars, in the panel, places each avatar's framing on the head a "
                + "detection model finds. Auto-frame, under the avatar in the character editor, does the same for one "
                + "portrait. Adding or replacing art in the character editor frames the avatars whose pictures changed; "
                + "a framing adjusted by hand is kept. The framing stays adjustable.\n"
                + "- A character can speak without being on stage.",
        },
        characterBehaviours: {
            title: "Character behaviours",
            body:
                "Behaviours are commands a character runs automatically when it starts or stops speaking. "
                + "They are set under Behaviours in the character's properties and written like commands in the story editor.\n"
                + "\n"
                + "- Every line puts each character on stage into one of two states. The speaker starts speaking and runs \"When starting to speak\"; every other character on stage stops speaking and runs \"When stopping speaking\". A character already in that state runs nothing, so consecutive lines by one character run it once, and a character that has just entered and not spoken yet runs \"When stopping speaking\" as soon as someone else speaks\n"
                + "- Narration counts as nobody speaking: every character on stage stops speaking\n"
                + "- Only characters on stage run behaviours. Nothing runs before a character enters or after it exits\n"
                + "- Behaviour commands start together with the line and do not delay its text. Commands on the same object run in order\n"
                + "- Only stage commands are allowed: transforms, expressions and appearance, bring to front, the camera and sound effects. A behaviour cannot enter, exit, change the music or jump\n"
                + "\n"
                + "Apply preset writes a common pair of commands, such as dimming when not speaking or enlarging when speaking. The numbers are relative to the character's entrance defaults, the commands can be edited like any other, and applying a preset for the same property again replaces them. Apply to all characters writes it for every character from their own entrance defaults, as one step of undo\n"
                + "\n"
                + "With \"Trigger character behaviours\" turned off in a line's properties, that line runs no behaviours and the speaker is treated as unchanged\n"
                + "\n"
                + "When a command written above a line sets the same property of the same character as a behaviour, the written command is used and project checks show a warning on that row",
        },
        appearances: {
            title: "Character appearances",
            body:
                "A character is drawn one of three ways, chosen when the character is created. It cannot be "
                + "changed afterwards.\n"
                + "\n"
                + "- Preset sprites: one finished image per pose.\n"
                + "- Layered sprite: layers switched by tags on axes, so a costume and an expression change "
                + "independently.\n"
                + "- Drawn by a runtime: a model drawn by Live2D Cubism, Spine or a custom runtime installed in this project. Story rows set its state with Motion, Appearance, Skin and Parameter; a motion loops until another row changes it and cannot be set to play once.\n"
                + "\n"
                + "Preset poses can be added in bulk with Add poses from images, beside Poses. It "
                + "lists the images in a library folder you choose, subfolders included, whose names start with one of "
                + "the character's prefixes, such as Miki_Seifuku_Frown.png for Miki. Choose images picks them one by one instead, whatever their names. A pose is named after its file name with the "
                + "prefix taken off, cut at the separators and joined again: Miki_Seifuku_Frown becomes Seifuku_Frown. Prefixes, "
                + "separators and the joiner can be changed in the dialog and are remembered per character, along with the folder. "
                + "Images the character already uses start unticked, and the whole addition is one step of undo.\n"
                + "\n"
                + "For preset and layered sprites, the dialog avatar is generated from the drawn result and by default changes with every axis; "
                + "an axis with Avatar varies with this axis switched off leaves it unchanged. Where no differential gives one, dialogue shows the Default dialog avatar "
                + "from the character's properties.\n"
                + "\n"
                + "A character drawn by a runtime has no generated avatar. Dialogue shows its Default dialog avatar, or none when it is not set.",
        },
        puppetRuntimes: {
            title: "Model runtimes",
            body:
                "A model is drawn by a runtime, and Studio includes none. Each project installs the runtimes it "
                + "needs, once each.\n"
                + "\n"
                + "- Studio does not download runtimes. A runtime comes from its vendor, and its terms "
                + "are accepted there.\n"
                + "- Live2D and Spine are licensed by their own companies. Their terms are shown before the "
                + "install starts, and they apply to the shipped game.\n"
                + "- After a runtime is removed, a character keeps the runtime's name and draws an empty box "
                + "until it is installed again.",
        },
        audio: {
            title: "Audio tracks",
            body:
                "A track is a volume group. It feeds the track above it or the main output, so lowering one "
                + "track lowers everything under it.\n"
                + "\n"
                + "- A clip plays at its own level multiplied by every track above it. Tracks only lower volume.\n"
                + "- Renaming a track does not affect playback. Story rows do not reference a track by name.",
        },
        audioClips: {
            title: "Trimming and looping a clip",
            body:
                "Opening an audio asset shows its waveform, where three marks can be set: the in point, the "
                + "loop point and the out point.\n"
                + "\n"
                + "- With a loop point set, the opening plays once and the part after it repeats.\n"
                + "- The marks belong to the asset, so every row that plays it uses them.\n"
                + "- Under the waveform, the loop seam shows the end of the loop beside the point it returns to. "
                + "Dragging either half sideways moves that mark. Audition seam plays a few seconds either side of it.\n"
                + "- Levels lists the peak, the loudness, the silence at each end and any clipping.\n"
                + "- Gain lowers the clip's volume wherever the game plays it. Align loudness sets it from the "
                + "measured loudness, so every aligned clip plays at the same level. A clip cannot be made louder.\n"
                + "- Clear all markers plays and loops the whole file again.\n"
                + "- Scrolling with Option (Alt) held magnifies the waveform vertically. Only the display changes.\n"
                + "- Playback, movement, marking and zooming all have keyboard actions.",
        },
        videoClips: {
            title: "Inspecting a video",
            body:
                "Opening a video asset shows the picture, a timeline of its frames and, when the clip has sound, "
                + "its waveform. Nothing here changes the file.\n"
                + "\n"
                + "- Dragging along the ruler scrubs through the clip. Dragging below it selects a range, and play "
                + "repeats the range while Loop is on.\n"
                + "- The arrow keys step one frame at a time. The frame number and frame rate are in the status bar.\n"
                + "- Preview loop seam plays the last two seconds and carries on into the first two, the way a "
                + "looping clip turns around in the game.\n"
                + "- The zoom menu sets the picture's size. Scrolling with Command (Ctrl) held zooms at the pointer, "
                + "and double-clicking switches between the fitted view and actual pixels.\n"
                + "- A clip with transparent pixels is shown over a checkerboard.\n"
                + "- Save frame as image adds the frame on screen to the image assets at the clip's own resolution, "
                + "for use as a poster or a still.",
        },
        voice: {
            title: "Voice-over",
            body:
                "A voice language holds one clip per line of narration and dialogue. The panel lists the voice languages with how "
                + "much of the story each covers, and opening one shows its voice table.\n"
                + "\n"
                + "- Studio imports existing clips. It does not record.\n"
                + "- Import audio takes several files at once, and links each file whose name follows the "
                + "Recording filename pattern to its line.\n"
                + "- Export recording script writes the lines to record as a spreadsheet file for the person "
                + "recording them. It lists each line's file name, speaker, scene, text, status and note; the last "
                + "column, Line ID, is what Import recording script uses to bring notes and statuses back to "
                + "their lines, and is not to be edited.\n"
                + "- A line whose text changed after its clip was assigned is marked Outdated, and Export pickup "
                + "script writes only those lines. When the pickups are imported, their files can replace the old takes' files.\n"
                + "- Choice options become lines to record only while Voice choice options is on.",
        },
        localization: {
            title: "Languages",
            body:
                "Every line can carry a translation per language. A translation is in one of four states: "
                + "untranslated, machine, translated or reviewed. When the original text changes after a "
                + "translation, the translation is marked To review.\n"
                + "\n"
                + "- The translation table has two modes: Translate, for writing translations, and Review, for "
                + "approving or returning translated lines one at a time.\n"
                + "- A language can be exported as CSV, XLIFF, PO or JSON, translated elsewhere, and imported "
                + "back. The import reports how many lines it applied, how many were unchanged and how many it "
                + "could not match.\n"
                + "- Export and import are in the language row's More menu and on the toolbar of the language's "
                + "translation table.\n"
                + "- In an exported file, a translation key's row names the pages and components that use the key.\n"
                + "- Words written directly on an interface widget are translated like a line: each widget's own "
                + "words have a row in the translation table, except words made only of digits and symbols, and "
                + "sample text.\n"
                + "- Words typed into a blueprint have no row in the table. A blueprint takes words that follow the language from Translation Key Text\n"
                + "- A translation key is words shared by every widget that names it. They show its words whether "
                + "or not the project has a source language, and the key is translated once.\n"
                + "- Removing a key, or bringing in widgets that use a key the project does not have, gives those "
                + "widgets the key's words and translations as their own.\n"
                + "- Changing language during a game restarts it and returns the player to the line they "
                + "were on. Project settings offer two alternatives: restart without "
                + "keeping the playthrough, or apply the next time the game is started.",
        },
        brand: {
            title: "Colors and fonts",
            body:
                "A color or a font decided here can be used anywhere in the project. A field set to a "
                + "project color follows it, so changing the color here changes every place that uses it.\n"
                + "\n"
                + "- The colors at the top belong to the project. The groups under them are the parts each "
                + "control is painted with, and every part follows one of the colors above by default.\n"
                + "- A part can be pointed at a different color, or given a color of its own.\n"
                + "- Deleting a color does not rewrite the places that used it. Those places fall back to "
                + "their own default color, and the project check reports them.\n"
                + "- The fonts are a list in priority order: text is set in the first of them that has the "
                + "character. A widget that names no font of its own is set in this list, and one that "
                + "names a font falls back to the list for the characters that font does not have.\n"
                + "- A font in the list can be limited to some of the project's languages. A language "
                + "then uses the list with the fonts limited to other languages left out, so one list "
                + "serves every language and adding a language asks for nothing. A font that is not "
                + "limited is used for every language, which is how every font starts.\n"
                + "- Limits appear only once the project has a second language. When a font is added, "
                + "Studio reads the font file and fills the limit in if the font states which language "
                + "it was made for; it leaves it empty otherwise.\n"
                + "- The project check reports characters the script uses that no font in the list can "
                + "draw, for each language.\n"
                + "- A widget is checked in the font of each of its states. A character only one state's font "
                + "cannot draw is reported with the state's name.",
        },
        inputActions: {
            title: "Input actions",
            body:
                "An input action is a name for something a player wants to do, together with the gestures "
                + "that trigger it. A blueprint answers the name, so the gestures can change without the "
                + "graph changing with them.\n"
                + "\n"
                + "Three steps put one on screen.\n"
                + "\n"
                + "- Name the action in the Input Actions panel and give it its bindings.\n"
                + "- Select the interface that reacts to it, and choose Add actions in the Input section of its "
                + "properties.\n"
                + "- Add an On Action node to that interface's blueprint and pick the action.\n"
                + "\n"
                + "An interface answers only the actions listed in its Input section, so naming an action does not "
                + "make every screen react to it.",
        },
        inputActionBindings: {
            title: "Bindings and devices",
            body:
                "A binding is one way to trigger an action. An action takes as many as it needs, so the same "
                + "action can be a key on a desktop and a gesture on a phone.\n"
                + "\n"
                + "The picker is grouped by device, and each device names the gesture the way it produces it.\n"
                + "\n"
                + "- Mouse: click, double click, right click, middle click, and the wheel.\n"
                + "- Trackpad: sliding left and right, which a wheel cannot do.\n"
                + "- Touch screen: tap, long press, and sliding in four directions.\n"
                + "- Keyboard: press the combination to record it.\n"
                + "- Gamepad: pick a button by its Xbox name.\n"
                + "\n"
                + "A gesture that more than one device produces is added once and works on all of them. Each "
                + "binding is marked with the devices that reach it.\n"
                + "\n"
                + "A long press comes only from a finger, so an action bound to it alone does nothing on a "
                + "desktop.",
        },
        inputActionAnswering: {
            title: "Answering an action",
            body:
                "An interface's Input section lists the actions it answers. Add actions picks from the actions "
                + "the project names, and an action that is not listed is not answered.\n"
                + "\n"
                + "Once an action fires, After it fires decides where the input goes: Intercept stops it at that "
                + "interface, and Continue carries it on to what is drawn behind it. Intercept is the default.\n"
                + "\n"
                + "A control under the pointer takes the input first, so an action bound to a click does not "
                + "fire when the player clicked a button inside the interface.\n"
                + "\n"
                + "A scrolling list is the one exception, and only for a scroll: it keeps the scroll while it "
                + "has somewhere left to travel and lets it through once it does not. That is what lets one "
                + "more pull at the bottom of a list close the page the list is in.\n"
                + "\n"
                + "Keys and gamepad buttons go to one place at a time: the modal layer on top, or the page on top, or, while the "
                + "story is on screen with nothing over it, the interfaces on the stage such as the dialogue "
                + "box. A key held down fires its action once. When a button or list row has the keyboard "
                + "focus, Enter and Space press it and fire no action.",
        },
        inputActionsInBlueprints: {
            title: "Actions in blueprints",
            body:
                "Three nodes read input actions.\n"
                + "\n"
                + "- On Action runs when the action fires. It reports which device raised it and where the "
                + "pointer was. It belongs to an interface or to the App logic blueprint, not to one widget. "
                + "On the App logic blueprint it runs for every action on every screen, before any interface "
                + "answers it.\n"
                + "- Is Action Held answers whether the action is held at this moment. A key, a mouse button "
                + "and a long press can be held; a scroll is an instant and a double click is a sequence, so "
                + "both read false.\n"
                + "- Get Input Device answers which device the player is using, for a line that has to read "
                + "differently on a phone.\n"
                + "\n"
                + "A widget that reacts to being clicked uses its own Mouse Click head instead. An action is "
                + "what the interface does with an input nothing on it wanted.",
        },
        focusNavigation: {
            title: "Focus navigation",
            body:
                "Focus navigation moves the focus between the controls on screen for a player using a keyboard "
                + "or a gamepad. One control holds the focus at a time, and Confirm presses it.\n"
                + "\n"
                + "Under Focus navigation in the Input Actions panel, each operation has a slot filled by one of the "
                + "project's actions, and the action's bindings perform the operation. A project whose actions fill "
                + "no slot has no focus navigation. Add actions for empty slots creates an action for each empty "
                + "slot, with keyboard and gamepad bindings.\n"
                + "\n"
                + "- Move up, Move down, Move left and Move right go to the nearest control in that direction on "
                + "screen. A focused slider takes the directions along its track and changes its value.\n"
                + "- Next control and Previous control step through the controls one at a time, and continue from "
                + "the opposite end after the last one. A list counts as one control.\n"
                + "- Confirm presses the focused control. During the story, with nothing focused, it advances the "
                + "dialogue.\n"
                + "- Back closes the modal layer on top when the layer is dismissible, and otherwise returns to the "
                + "previous page.\n"
                + "- Quick menu, during the story, moves the focus onto the buttons of the game UI on the stage. "
                + "Quick menu or Back moves it off them.\n"
                + "\n"
                + "The focus moves within the modal layer or the page on top, and during the story within the choice "
                + "menu. A press does not move the focus when that interface answers it, through an action in its "
                + "Input section or through a head for the key or button in its blueprint or the App logic "
                + "blueprint.\n"
                + "\n"
                + "Moving the pointer onto a control takes the focus off any other control, and the next direction "
                + "starts from the control under the pointer.\n"
                + "\n"
                + "A control whose appearance has a Focused state is drawn in that state while it holds the focus. "
                + "A control without one shows a default focus ring, which appears only while the player uses a "
                + "keyboard or a gamepad. A widget's Focus and Blur heads run when the focus arrives on it and when "
                + "it leaves.",
        },
        pageMusic: {
            title: "Page music",
            body:
                "The Music section of a page's properties decides what music plays while the page is on screen.\n"
                + "\n"
                + "- With no music chosen, the row reads Keep current music, and the page changes nothing. "
                + "Whatever was playing when the page opened goes on playing.\n"
                + "- With music chosen, the page plays it. If the same music is already playing on the same track, it "
                + "carries on without a break. Otherwise the music playing fades out over its own fade and the new "
                + "music fades in over the page's.\n"
                + "- No music, beside Choose page music, plays nothing while the page is on screen. Clear goes back "
                + "to keeping the current music.\n"
                + "\n"
                + "Going back to a page underneath brings that page's music back. A page opened with Replace Page "
                + "that keeps the current music goes on playing the music of the page it replaced.\n"
                + "\n"
                + "The Play Page Music and Stop Page Music blueprint nodes change a page's music while it is open, "
                + "for example to the track pressed in a music room.\n"
                + "\n"
                + "While a game is running, the story decides the music. The page's music fades out when a game "
                + "starts or a save is loaded, and pages opened during the game play no page music of their own.",
        },
        focusNavigationSettings: {
            title: "Navigation settings",
            body:
                "The Navigation sections in the properties panel set where the focus starts on an interface and "
                + "where each direction takes it. With nothing set, every control can take the focus, and each "
                + "direction goes to the nearest control on screen.\n"
                + "\n"
                + "Pages, and the Choice game UI, have three settings.\n"
                + "\n"
                + "- Starting focus names the element the focus starts on. Automatic starts on an element set as "
                + "Use as starting focus, and otherwise on the first control from the top left.\n"
                + "- Focus on open decides whether a control takes the focus as the interface opens. Keyboard or "
                + "gamepad, the default, does so when the player last used one of them, and Always does so every "
                + "time. Otherwise the focus appears at the first direction pressed.\n"
                + "- Loop at edges continues a move past the edge of the interface from the opposite side.\n"
                + "\n"
                + "Returning to a page puts the focus back on the control it was on when the player left.\n"
                + "\n"
                + "Each element on an interface has its own settings.\n"
                + "\n"
                + "- With Focusable on Automatic, the default, an element can take the focus when it is a control. "
                + "Always lets any element take it, and Confirm on the element acts as a click. Never takes the "
                + "element and everything inside it out of navigation.\n"
                + "- Use as starting focus starts the focus on the element, unless the interface's Starting focus "
                + "names another.\n"
                + "- Navigation group, on an element that holds others, keeps the focus inside while a control "
                + "inside lies in the pressed direction. With Loop at edges, a move past the edge of the group "
                + "continues from its opposite side. With Remember last focus, a focus entering the group again "
                + "lands on the control it last left the group from.\n"
                + "- Up, Down, Left and Right name where each direction goes when the focus leaves the element. By "
                + "layout goes to the nearest control in that direction.",
        },
        uiSurfaces: {
            title: "Game screens",
            body:
                "The UI editor builds the game's own screens: the main menu, save and load, the dialogue box. "
                + "Widgets are placed on a surface, and a blueprint decides what they do.\n"
                + "\n"
                + "- The surface is drawn at the size the game draws it, so the placement matches what players "
                + "see.\n"
                + "- A surface belongs to the game. Changing one changes the shipped game, not Studio.\n"
                + "- The selection's width and height show under it. While dragging, an alignment guide runs only "
                + "as far as what it lines up, and labels the gap to the nearest of those.\n"
                + "- Hold Alt (Option) over another layer to see the distances from the selection to it; over empty "
                + "space, to the container the selection sits in.\n"
                + "- Drag just outside a corner, or the middle of an edge, of the selection to rotate it; hold Shift to turn in 15° steps.\n"
                + "- On a game UI surface, Game UI reference in the canvas toolbar shows the other game UI faintly, "
                + "in the place and stacking order the game draws it. The reference cannot be selected or edited.\n"
                + "- On a game UI surface, Show this interface in the live preview in the canvas toolbar opens the live "
                + "preview at a story row that shows it: a line for the dialogue box, a menu for the choices. Edits on the "
                + "canvas appear in the preview as they are made.\n"
                + "- With Grid on in the snap settings, a moved element's top-left corner and a resized edge land on "
                + "the grid, which starts at the surface's top-left corner. The grid size is set in the same menu "
                + "and kept per project.\n"
                + "- Snap to grid moves each selected element's top-left corner to the nearest grid point, with grid "
                + "snapping on or off.",
        },
        designImport: {
            title: "Importing designs",
            body:
                "A screen drawn in another tool becomes a page in the UI editor. "
                + "In the Interfaces panel, choose Import design and pick a Figma export, a PSD, or one or more images.\n"
                + "\n"
                + "- Figma: export frames with the NarraLeaf Studio Export plugin. Frames, groups and rectangles become containers, "
                + "auto layout becomes a stack where a stack can express it, text becomes text, and vectors and masks arrive as pictures.\n"
                + "- PSD: groups become containers and each layer becomes an image where Photoshop drew it. "
                + "Clipped layers and layers with blend modes are merged into the layer they belong to, and hidden layers are left out.\n"
                + "- Images: all the chosen images arrive on one page. Images the size of the largest one line up with it, "
                + "and smaller ones are placed in the centre to be moved into place.\n"
                + "\n"
                + "Each page is scaled to the project resolution, and its pictures go into a new folder in the image assets. "
                + "Everything that was simplified is listed after the import, such as PSD layer styles, which are not imported.\n"
                + "\n"
                + "Buttons drawn in states become working buttons. In a PSD or a Figma design, put the states in one group and name them normal, hover, pressed and disabled; "
                + "a text layer beside them becomes the label. Image files named start.png, start_hover.png and start_pressed.png become one button. "
                + "A Figma component with a State property becomes a button as well.\n"
                + "\n"
                + "A design of the running game can come in as Game UI instead of a page. Name its top-level groups for the Game UI they are: "
                + "dialog, choice, quick menu or notification. The import dialog then offers Game UI for that frame and names the project's Game UI it replaces; "
                + "one undo puts them back. Layers outside those groups, such as the background and sprites, are left out.\n"
                + "\n"
                + "- Dialogue box: a text named line becomes the sentence, a text named name shows the speaker's name, and a layer named avatar shows the speaker's avatar. "
                + "When the name sits in a group of its own, the group is shown only while a character speaks. "
                + "Without these names, the largest text becomes the line and the text above it the name.\n"
                + "- Choice: the first option drawn becomes the row of the choice list, its text the option's words, and the gap to the second option the spacing.\n"
                + "- Quick menu: buttons named auto, skip, log, save, load, config and hide do those jobs; Log, Save, Load and Config open the project's page of that name. "
                + "A state named on is the look Auto and Skip keep while they run.\n"
                + "- Notification: the first message drawn becomes the row of the notification list.\n"
                + "\n"
                + "In Figma, the plugin can mark layers instead of renaming them by hand: select layers and choose a Mark command under Plugins, NarraLeaf Studio Export in the right-click menu, "
                + "or use Mark as in the plugin panel. A mark wins over the layer's name. A layer Figma named is renamed for its job; a name you chose is kept, with the job in front. "
                + "The panel lists what the import will make of each frame, flags what it guessed by position and what is missing, and selects a layer on the canvas when you click its line.\n"
                + "\n"
                + "Text drawn into a picture cannot be translated. Keep button words as text on top of the picture.\n"
                + "\n"
                + "Install the Figma plugin from the Figma Community: search for NarraLeaf Studio Export, "
                + "or open figma.com/community/plugin/1707010640966969953.",
        },
        pageOverview: {
            title: "Page Overview",
            body:
                "Shows a page beside its controls, with a line from each control to every page, story or ending its "
                + "logic leads to. Opened from the first card in the Pages list, a page's menu, the Blueprint Overview "
                + "or the command palette.\n"
                + "\n"
                + "- The canvas works like the blueprint editor: scroll or drag with the middle button to pan, pinch to "
                + "zoom. Nodes can be dragged; Arrange puts them back.\n"
                + "- Each control is a node with an exec pin per place its logic leads. Unfolded, it shows a preview "
                + "of its blueprint; its other settings are in the properties panel.\n"
                + "- Lines are read from the blueprints. A dashed line means the target arrives on a wire and is only "
                + "known while the game runs.\n"
                + "- When a control's logic has one page step, Opens changes that page. Everything else is edited in "
                + "the blueprint.\n"
                + "- Dragging a control in the preview moves it. Controls arranged by a stack, a scroll area or a list "
                + "are moved on the canvas.\n"
                + "- Edits are undone with the page's own undo history.",
        },
        uiComponents: {
            title: "Reusable parts",
            body:
                "Widgets that belong together can be saved as a component and placed on any screen. Every "
                + "placement stays linked to the component, so changing the component changes all of them.\n"
                + "\n"
                + "- A placement can be moved, resized and rotated. Changing anything else requires unlinking it "
                + "first, after which it no longer follows the component.\n"
                + "- The library states how many placements each component has.\n"
                + "- Selecting a placement marks its component in the library.\n"
                + "- After a component is deleted, its placements show as missing until they are replaced or "
                + "unlinked.\n"
                + "- Parameters are declared on the component and set on each placement. A String parameter is "
                + "read by the component's blueprints with Get Component Param.\n"
                + "- A Text parameter holds words a player reads. Inside the component, a text or a button picks it "
                + "under Parameter, and each placement shows its own words on the canvas and in the game, written "
                + "directly or from a translation key. Words written directly on a placement are translated as that "
                + "placement's own, one row each in the translation table.",
        },
        blueprints: {
            title: "Blueprints",
            body:
                "A blueprint defines what a screen does: what runs when a button is pressed, what runs when the "
                + "screen opens. Every graph starts from an event.\n"
                + "\n"
                + "Execution follows the wires between the nodes. One kind of wire sets the order of execution, the "
                + "other carries values from one node into the next.\n"
                + "\n"
                + "- A blueprint with no layers shows a few templates that suit what it belongs to, the template "
                + "library and, last, a blank layer.\n"
                + "- The template library lists every template for the blueprint by category, with a preview of "
                + "the graph each one adds. The button beside New in the layer panel opens it too.\n"
                + "- Right-click the canvas to add a node. It follows the cursor until it is placed.\n"
                + "- The toolbar sets what a drag on empty canvas does: selecting, or moving the view.\n"
                + "- A selection can be framed as a group that moves as one, and the whole graph can be "
                + "arranged from left to right.\n"
                + "- Each pin takes one wire. Values with no wire are typed on the node itself.\n"
                + "- Several event heads can listen for the same event. They all start when it happens, and none "
                + "waits for another to finish.\n"
                + "- Problems are listed under the canvas, and selecting one selects what it refers to.\n"
                + "- Pasting blueprint text, such as a layer written in the blueprint text format by an AI tool, adds "
                + "its nodes and wires to the open graph as one undo step. Text with an error adds nothing, and a "
                + "notification names the line.\n"
                + "- Copy as Text, on a node's right-click menu, puts the selected nodes on the clipboard in the same "
                + "format, ready to paste into another graph or an AI tool.\n"
                + "- Copy as Image, on the same menu, puts the selected nodes and the wires between them on the "
                + "clipboard as a PNG picture.\n"
                + "- The node reference on the website lists every node and its pins. Open the full page, below, "
                + "goes there.",
        },
        scripts: {
            title: "Scripts",
            body:
                "The logic of a page, a widget or a story row is a list of layers, and each layer is "
                + "either a blueprint or a script. A blueprint is a graph on a canvas. A script is a TypeScript "
                + "file under the project's scripts folder, written in an external editor. Studio creates the "
                + "file once and never writes it again.\n"
                + "\n"
                + "Every layer in the list runs, so a script can sit beside a graph in the same place and both "
                + "answer. New layer asks which of the two it is, and each row says which one it holds.\n"
                + "\n"
                + "- A script is entered through its exported functions. Which names this position calls follows "
                + "from where it sits, and the first lines of a new file list them. A story row uses the default "
                + "export instead.\n"
                + "- Open in editor opens the whole scripts folder. The types come from the files beside a script, "
                + "so an editor opened on one file alone resolves none of them.\n"
                + "- The Scripts section of the Assets panel lists every file under the scripts folder, which logic "
                + "runs each one, and which of them nothing runs.\n"
                + "- A file that fails to compile, and one that exports nothing this position calls, are reported "
                + "in Dev Mode. The blueprint list there names the file and says whether it loaded.\n"
                + "- Removing a layer leaves its file on disk. Deleting the file is done in the file manager.",
        },
        uiBindings: {
            title: "Values on a screen",
            body:
                "A widget can show a value that changes at run time instead of fixed content. Text, a button's "
                + "label, an image, a slider's value and a switch's state can each be answered by a Blueprint "
                + "Value.\n"
                + "\n"
                + "- Text and button labels choose between Direct, Translation key and Blueprint Value. The other "
                + "properties have a Blueprint Value button.\n"
                + "- Open Blueprint Value edits the graph, and a Return Value node hands back the result.\n"
                + "- A Blueprint Value reads the variables of its page and of App logic, and saved and persistent "
                + "variables, directly. Other variables are read through Call Fn.\n"
                + "- When a variable the Blueprint Value read is written, the widget shows the new value.\n"
                + "- Translation Key Text gives a translation key's text in the player's language, and Format fills "
                + "values into it. When the player changes language, the widget shows the new language.\n"
                + "- A widget inside a list row can also show one field of that row, chosen under Field.\n"
                + "- A widget inside a component can show one of the component's Text parameters, chosen under "
                + "Parameter. Its own words are then sample text, drawn only while the component is edited.\n"
                + "- Under a Blueprint Value, a field of a list row or a Text parameter of a component, the widget's "
                + "own words are sample text. They are drawn in the editor only, are not part of the built game and "
                + "are not translated.\n"
                + "- A widget whose words a blueprint writes while the game runs, with Set Text, Clear Text or Set "
                + "Label, lists those blueprints under its text. Its own words are the default value, which the game "
                + "shows in the player's language until the first write. Append Text adds to the words on screen.\n"
                + "- Words a blueprint writes while the game runs are shown as written, in every language, ahead of "
                + "a translation key and a Blueprint Value, until the page is opened again. Get Text and Get Label "
                + "read the words on screen.\n"
                + "- Writes made by a script layer are not listed.",
        },
        networkNodes: {
            title: "Network requests",
            body:
                "The Fetch node makes an HTTP request while the game runs, for an online notice board or a "
                + "leaderboard. It leaves by one of four paths: the request succeeded, the server answered with an "
                + "error, the network failed, or the request timed out.\n"
                + "\n"
                + "- Fetch produces a Response. Read Response Text or Read Response JSON turns it into a value.\n"
                + "- A Response is only readable during the run that fetched it. To keep the data, read it and "
                + "store it in a variable.\n"
                + "- The network policy in project settings decides whether these nodes run. With no "
                + "network access, the project reports an error and the build is refused.\n"
                + "- Only http and https addresses can be fetched.",
        },
        spellcheck: {
            title: "Spelling",
            body:
                "The source text of a story is checked for spelling. Translations are not.\n"
                + "\n"
                + "The language follows the project's source language, and can be set to another one, or to none, "
                + "in Settings. A language is checked once its dictionary has been downloaded, under Editor › "
                + "Spell checking in the same place. Until then nothing is marked.\n"
                + "\n"
                + "- A red wave marks a misspelling. Right-clicking it offers replacements, and offers to add the "
                + "word to the project dictionary.\n"
                + "- Chinese and Japanese are read a word at a time against the dictionary of the language. What "
                + "is marked is a run of characters that spells no word in it. A mistyped character that spells "
                + "another word is not found.",
        },
        lint: {
            title: "Project checks",
            body:
                "Checks read the whole project and report what will not run: references to assets that no longer exist, jumps to labels that were never declared, rows the compiler will not accept, media formats the chosen platform cannot play.\n"
                + "\n"
                + "The Problems panel lists the findings and updates them shortly after each edit. The status bar shows how many errors and warnings there are.\n"
                + "\n"
                + "- Selecting a finding opens the place it is about. Its ? opens the rule: what it found and how to fix it.\n"
                + "- Each rule reports at the level set in Project ▸ Project ▸ Project check. A minor warning is listed in the panel, is not counted in the status bar, and never stops a build.\n"
                + "- Check Project reads every file again, including assets changed outside Studio.\n"
                + "- Running the checks modifies nothing.",
        },
        tests: {
            title: "Tests",
            body:
                "A test runs the game and reports whether a condition held: that an ending can be reached, that "
                + "nothing failed during the run.\n"
                + "\n"
                + "- The list contains Studio's own tests and the tests added by plugins. A windowed test opens "
                + "a game window, a headless test runs without one.\n"
                + "- A test can ask for a value before it starts, such as which ending to play to. It opens on "
                + "what that test was last run with in this project.\n"
                + "- A test that cannot start remains in the list, disabled, with the reason beside it.\n"
                + "- Starting a test closes this dialog. The output appears in the console, and the report "
                + "opens when the run finishes.\n"
                + "- A test reports passed, failed or skipped. Cancelled and errored mean the run did not finish, "
                + "not that the game failed the test.\n"
                + "- The report retains the findings of the last run until the test runs again.",
        },
        recovery: {
            title: "Recovery mode",
            body:
                "When part of a project cannot be read, Studio offers to open the window read-only and without "
                + "plugins. Nothing is written in this mode.\n"
                + "\n"
                + "- The panel lists every failure, each with the error it reported.\n"
                + "- The load checks read the project one part at a time and report the result. The parts that load "
                + "can be browsed as usual.\n"
                + "- With a version history in the project, a working version can be restored from here.\n"
                + "- Leaving recovery mode reopens the project normally.",
        },
        dashboard: {
            title: "Project statistics",
            body:
                "The dashboard counts what the project holds and what was added recently: scenes, lines, words, "
                + "characters, assets and the days with writing.\n"
                + "\n"
                + "- Words are counted from story text, so a day spent only on screens, assets or blueprints "
                + "records no words.\n"
                + "- Counting starts the first time the project is opened in a Studio version that records them. "
                + "Work before that is not counted.",
        },
        versionControl: {
            // Not "Versions": that is the section heading it sits under, and the list read as a
            // heading followed by itself.
            title: "Version control",
            body:
                "A version is a point that can be returned to, and history is kept inside the project folder. "
                + "Submitting creates a version, and Studio also records checkpoints of its own: at the interval "
                + "set in Settings, every 15 minutes by default and only when something changed, and before the "
                + "workspace closes, before a build and before a restore.\n"
                + "\n"
                + "- Submitting a version appends to the list. It never replaces or removes an existing version.\n"
                + "- Changes are not detected automatically. Run a check to list them.\n"
                + "- A team project keeps its history on the Team server instead, and none of this applies to it.",
        },
        versionChanges: {
            title: "Changes since the last version",
            body:
                "Before a version is submitted, Studio can list the differences from the last one: which files "
                + "changed, and inside them which scenes, rows, characters and assets changed.\n"
                + "\n"
                + "- Differences are computed when a check is run. The list states when it was last checked.\n"
                + "- A row that changed is shown with both sides, before and after.\n"
                + "- Viewing differences writes nothing. The project is not modified.",
        },
        versionConflicts: {
            title: "Merge conflicts",
            body:
                "When the same part of a file changed locally and on the server, the merge stops and asks which "
                + "side to keep. The project stays frozen until every conflict has an answer.\n"
                + "\n"
                + "- Both sides are shown side by side, and one side is kept per item.\n"
                + "- Everything that merged automatically is already in place. Only the parts that could not be "
                + "merged require an answer.\n"
                + "- Finishing the merge submits a version, and the result is stored in the history like any "
                + "other.\n"
                + "- A team project has no merge. Offline edits the server could not apply are listed in its "
                + "version history instead.",
        },
        versionServer: {
            title: "Working with a server",
            body:
                "A project can be connected to a version control server and exchange versions with it. Nothing "
                + "is sent or fetched except by an explicit action.\n"
                + "\n"
                + "- Send uploads submitted versions to the server.\n"
                + "- Get downloads the versions on the server and merges them into the local project.\n"
                + "- When both sides have new versions, Get first and Send afterwards.\n"
                + "- The server, and the account versions are recorded under, are set in NarraLeaf Team, opened "
                + "from the bottom-left corner of the window or from Manage Team in the title bar's account "
                + "menu.\n"
                + "- On a Team server that supports realtime collaboration, a project is synced while it is "
                + "edited and has no Send or Get.\n"
                + "- While a team project is open, its server cannot be changed or signed out of. Once it is "
                + "closed, convert it to a personal project from the launcher, or sign out of the server in "
                + "Settings.\n"
                + "- After signing out of a server, opening a team project that uses it asks to sign in first. It "
                + "can also be opened without signing in, and changes are then saved on this machine only.",
        },
        teamProject: {
            title: "Team projects",
            body:
                "A project on a Team server that supports realtime collaboration is a team project. Each edit "
                + "is sent to the server as it is made, and everyone with the project open sees it.\n"
                + "\n"
                + "- Version history is in the account menu in the title bar. The server saves a version when the "
                + "project is idle, and Save version marks a point by hand.\n"
                + "- View opens a saved version without changing anything. Compare with now lists what changed "
                + "since it.\n"
                + "- Restore applies an earlier version for everyone. It is saved as a new version and can be "
                + "undone the same way.\n"
                + "- Offline, edits are kept on this machine and sent after reconnecting. Edits that could not be "
                + "applied are listed in the version history, and each one can be applied by choice.\n"
                + "- The project's owners decide which parts each member may edit. A read-only role edits "
                + "nothing.\n"
                + "- Upload to…, in the launcher menu of a project on this machine, sends the project and its "
                + "version history to the server that is signed in, and makes it a team project. Members are "
                + "added in the web console.\n"
                + "- Convert to personal project, in the launcher, keeps a copy consistent with the server. "
                + "Reconnect to the team project later sends the changes back and lists anything the team also "
                + "changed to choose from.",
        },
        versionViewing: {
            title: "Viewing an old version",
            body:
                "Opening a version from the list shows the editors as they were at that point. The files in the "
                + "project are not modified, and nothing is saved while a version is open.\n"
                + "\n"
                + "- Stop Viewing History returns to the current work, unchanged.\n"
                + "- Anything typed while a version is open is discarded on leaving.",
        },
        versionRestore: {
            title: "Restoring a version",
            body:
                "Restoring replaces the files in the project with that version's contents. It is the only action "
                + "in the version rail that modifies what is on disk.\n"
                + "\n"
                + "- If anything has not been committed, the current state is recorded as a checkpoint first. To "
                + "return to it, restore that checkpoint.\n"
                + "- No version is removed. The restored state is appended as a new one.",
        },
        freeze: {
            title: "Frozen projects",
            body:
                "A frozen project is not written to. Editors open and content can be read, but changes are "
                + "not saved to disk.\n"
                + "\n"
                + "- Studio freezes the project while an old version is open and while a merge is unfinished. It "
                + "can also be frozen manually.\n"
                + "- Controls that would write are disabled rather than hidden, so the layout stays the same.",
        },
        build: {
            title: "Builds",
            body:
                "A build produces the files delivered to players. Choose the target platforms and formats.\n"
                + "\n"
                + "- Every platform builds on Windows and on a Mac. On Windows, macOS builds only as a zip, and "
                + "Linux as a zip or an AppImage.\n"
                + "- An unsigned build runs, but the first launch shows a security prompt on Windows and macOS.\n"
                + "- Icons come from Project ▸ App. A platform whose icon has not been generated builds with the "
                + "NarraLeaf icon.",
        },
        playerExport: {
            title: "NarraLeaf Player exports",
            body:
                "NarraLeaf Player is a launcher that runs many games. A Player build is one .nlgame file. Players install NarraLeaf Player first, then open the file in it. Asset encryption and the network policy do not apply to the file, and it carries no DLC.\n"
                + "\n"
                + "- The publisher ID and the project's identifier form the game id, @publisher/game. Saves are bound to it, so do not change it after release.\n"
                + "- A wide or large tile image replaces the generated tile in the launcher. Leave both empty to use the project icon.\n"
                + "- Quick start skips the title screen and enters the Start Game target. Turn it off when the title screen does setup the story needs.\n"
                + "- Point the Player row in Project ▸ Settings ▸ Signing at a publisher key and the package is signed. The Player remembers that key on first install and warns players when a later update is signed by another key or not at all. Back up the key file, and publish its fingerprint so players can compare.",
        },
        saveLocation: {
            title: "Where saves are kept",
            body:
                "A shipped desktop game writes the player's files to one of two places, answered "
                + "here for Windows and Linux and again for macOS.\n"
                + "\n"
                + "- The game's folder: the files travel with the player's copy of the game. Copying "
                + "that folder to another machine carries their progress; removing the game removes "
                + "them; everyone using that computer shares one set.\n"
                + "- The user folder: every person using the computer has their own, and removing "
                + "the game leaves them in place. A storefront's save synchronisation can be pointed "
                + "at this one.",
        },
        // The three states a save can be in against the build in front of it, and which of the two
        // settings answers for each. A parent topic rather than a preamble repeated on both rows.
        olderSaves: {
            title: "Older saves",
            body:
                "A player's save falls into one of three cases. The settings on this page decide two of "
                + "them.\n"
                + "\n"
                + "- Written by this build: restored in full. Neither setting applies.\n"
                + "- Same story, another project version: decided by the first setting.\n"
                + "- Written before the story changed: decided by the second setting.\n"
                + "\n"
                + "A save that is not restored is absent from the save list. The player is never offered a "
                + "slot that cannot be read.",
        },
        saveSameStory: {
            title: "Saves from another project version",
            body:
                "The story is unchanged, and the line the save records is still in it.\n"
                + "\n"
                + "- Restore progress: play continues from that line.\n"
                + "- Do not restore progress: the slot is absent from the save list, and a load request "
                + "fails.",
        },
        saveStoryChanged: {
            title: "Saves from before a story change",
            body:
                "The story was edited after the save was written. The line the save records may no longer "
                + "be present.\n"
                + "\n"
                + "- Restore progress anyway: play continues from that line, and fails when the story "
                + "lacks what the save requires.\n"
                + "- Return to where it stopped: play starts again on that line, at the start of its scene "
                + "when the line is absent, and fails when the scene is absent as well. Variables and "
                + "visited scenes are kept. The stage and the backlog are not.\n"
                + "- Do not restore progress: the slot is absent from the save list, and a load request "
                + "fails.",
        },
        projectCleanup: {
            title: "Cleaning up a project",
            body:
                "Clean Up Project in the Run menu takes away what has piled up in the project and nothing uses. Each row shows how much it would change; a row with nothing to change is greyed\n"
                + "\n"
                + "- Clear project cache deletes asset thumbnails and the files builds and previews leave in the project. They are made again when needed. Preview saves are kept\n"
                + "- Delete unused assets removes the assets no story, page, blueprint, character or setting uses, and lists their names when ticked. Those a blueprint may pick while the game runs are listed apart and start unticked\n"
                + "- Delete unwired blueprint nodes removes nodes with no wire in or out that cannot run on their own. Event heads, function entries and comments stay\n"
                + "- Delete orphaned comments removes comment threads whose row is in no story\n"
                + "- Delete orphaned translations removes translations of lines that are in no story. Translations of disabled lines stay\n"
                + "\n"
                + "Blueprint changes undo in each blueprint's editor, and deleted assets and comments return with one undo each. Deleted translations cannot be restored",
        },
        patches: {
            title: "Patches",
            body:
                "A patch delivers later changes to an installed game: the story, the pages, the translations, "
                + "the voice lines and the assets. Application files and the engine version remain as the "
                + "installed build produced them.\n"
                + "\n"
                + "- A patch opens only in builds of the variant it was exported for, and only in builds "
                + "produced after the project has a distribution key.\n"
                + "- The build a patch updates is either built as part of the export, or named as a build "
                + "folder an earlier build produced. Building it compares two variants of the project as it "
                + "stands now; an edition upgrade and a DLC are made this way. Naming a folder compares "
                + "against that build; a fix to something already released is made this way.\n"
                + "- The content comes from the variant selected below the build, and it need not be the "
                + "same variant. A patch that installs into the demo and carries the full game's content "
                + "turns that demo into the full game.\n"
                + "- The patch is limited to the files that differ from the build it updates, and to the "
                + "changes it makes to that build\u2019s content. Where no build is named and none is "
                + "built, the patch includes the whole game and replaces the content of any patch "
                + "installed below it.\n"
                + "- Several patches installed together each apply. Where two of them change the same scene, "
                + "page, entry or file, the higher layer applies over the lower one.\n"
                + "- The export produces a folder named patch. Placing that folder in the game's folder "
                + "installs the patch, and deleting it restores the installed build. A DLC is written to a "
                + "folder named DLC instead, under the name its own record states.\n"
                + "- The checks that precede a build also precede an export, and both report in the build "
                + "console.\n"
                + "- Where there is a build to compare against, the export also reports which saves made "
                + "against it will no longer load. That report is a warning and does not stop the export.",
        },
        // `main` is the release variant's name, and it is the same word in every language: a story
        // expression compares it as a string inside the shipped game, where no catalog is reached.
        // Written out here rather than interpolated because a topic body is one static string.
        buildVariant: {
            title: "Variant selection",
            body:
                "A build produces one variant of the project. The variant named main carries the "
                + "project's own application name, identifier and version; another variant carries "
                + "what it states instead.\n"
                + "\n"
                + "- The pages after this one describe the selected variant.\n"
                + "- File names carry the variant, so two variants built into one folder do not replace "
                + "each other.\n"
                + "- This page appears once the project has a variant beside main.",
        },
        appTags: {
            title: "Build variants",
            body:
                "A variant is one edition of the project, such as a demo. Every project has the variant "
                + "named main, and each variant added beside it begins identical to main. The name "
                + "main is the same in every language.\n"
                + "\n"
                + "- A variant stores only the values it changes. A field left empty shows the main "
                + "value and follows it.\n"
                + "- Restore removes the variant's own value, and the field follows main again.\n"
                + "- Deleting a variant does not rewrite what pointed at it. Those places read main "
                + "from then on, and the count beside Delete states how many.",
        },
        variantContent: {
            title: "Variant build contents",
            body:
                "A cut point row ends one variant's story at that row. A build of that variant carries "
                + "nothing written after it, and a scene left unreachable is dropped from the package. "
                + "Builds of every other variant carry the row as written.\n"
                + "\n"
                + "- A cut point sits at the top level of a scene. One inside a condition or a group "
                + "stops the build.\n"
                + "- A comparison against AppTag is settled before the build, so only the branch that "
                + "runs is packaged. A comparison that cannot be settled stops the build and names the row.\n"
                + "- Text, voice and images used only by the removed rows are left out with them.\n"
                + "- A variant can name the page shown after its story ends. With no page named, the "
                + "last frame stays on screen.",
        },
        icons: {
            title: "Icons",
            body:
                "One image is the application icon, and each platform's icons are generated from it in the sizes "
                + "and shapes that platform requires. A platform that needs a different image can be given its "
                + "own.\n"
                + "\n"
                + "- Generated icons are stored in the project, so a build on another machine uses the same set.\n"
                + "- An iOS icon cannot contain transparency. It is drawn on a background color, white by "
                + "default.\n"
                + "- A platform with no generated icons builds with the NarraLeaf icon.",
        },
        signing: {
            title: "Signing a build",
            body:
                "A signature states where a build came from. An unsigned build runs, but the first launch shows "
                + "a security prompt on Windows and macOS, and iOS installs nothing unsigned.\n"
                + "\n"
                + "- A credential is chosen per platform and stays on this machine. It does not travel with the "
                + "project.\n"
                + "- Before the build starts, the dialog states whether the chosen credential can be used here "
                + "and what is missing if it cannot.\n"
                + "- Android with no key chosen is signed with a local debug identity, which stores do not "
                + "accept.\n"
                + "- Only signed Windows and macOS builds check their game files for tampering. Unsigned builds "
                + "and every Linux build can be altered, and their packed content read, by anyone holding them.",
        },
        networkAllowlist: {
            title: "Network request allowlist",
            body:
                "The network policy in project settings has three positions: no network access, allowlisted addresses only, and any address. The middle one narrows the project to the addresses it lists; every other request is refused, in the editor preview and in the built game.\n"
                + "\n"
                + "- A host written alone covers every path under it. Write https://api.example.com/v1/* to cover one part of a host.\n"
                + "- * can replace the first host label, as in https://*.example.com/*.\n"
                + "- The scheme, the host and the port must match exactly. https://example.com does not cover http://example.com.\n"
                + "- Addresses a plugin declared are listed under the allowlist and are also reachable. They are the addresses approved when the plugin was installed.\n"
                + "- A Fetch node whose address is written out and not covered is reported by project checks, and the build is refused. An address a blueprint computes is refused while the game runs.\n"
                + "- A program a plugin ships runs outside the game process. The allowlist does not cover it.\n"
                + "- Under any address, local-network, link-local and carrier-grade NAT addresses are still refused; this machine's own addresses are not. To reach one of them, switch to the allowlist and list it.",
        },
        assetProtection: {
            title: "Asset protection",
            body:
                "With asset protection enabled, the images, audio, story text and plugin code inside a packaged "
                + "game are encrypted. The player's saves are not. Dev Mode is unaffected.\n"
                + "\n"
                + "- Web, Player, Android and iOS builds always ship without it.\n"
                + "- It prevents the files from being opened with ordinary tools. Reading them from the running "
                + "game is still possible.\n"
                + "- Whether the game may use the network is set by Network policy, in the same group of project "
                + "settings.",
        },
        screenEffects: {
            title: "Screen effect frame rate",
            body:
                "Snow, rain and sakura are baked for the project, and the rate set on Project ▸ App is how "
                + "many frames a second each one holds.\n"
                + "\n"
                + "30 is smooth for falling particles. A higher rate is more frames, so the bake takes "
                + "proportionally longer and the effect adds proportionally more to the download: 120 costs "
                + "four times what 30 does.\n"
                + "\n"
                + "A new rate applies to the next bake. Effects already baked at another rate stay in the "
                + "cache and are used again if the rate is set back.\n"
                + "\n"
                + "Ambience clips imported as assets keep the frame rate they were made at.",
        },
        assetCompression: {
            title: "Reducing download size",
            body:
                "Every build converts images to a smaller format where that loses no detail, removes the "
                + "metadata a file carries about who made it, and writes precompressed copies of the text files a "
                + "browser export serves. None of that changes the game, and none of it is a setting.\n"
                + "\n"
                + "Compression does change the game, and each kind of material has a switch of its own.\n"
                + "\n"
                + "- Compression is lossy. It produces much smaller files, and what it drops cannot be recovered.\n"
                + "- Each switch applies to every package the project builds, on every platform.\n"
                + "- A track can be set by one quality or by the encoder's own values. Switching to the second starts from what the first was already producing.\n"
                + "- The project keeps the files as they were imported. Only the shipped copy is compressed.\n"
                + "- A file that would not come out meaningfully smaller ships unchanged, as does video carrying "
                + "transparency.\n"
                + "- Precompressed text files are used only by a server configured to serve them. Every other host "
                + "serves the originals.",
        },
        plugins: {
            title: "Plugins",
            body:
                "A plugin adds capabilities to Studio: story commands, blueprint nodes, widgets, tests and "
                + "panels.\n"
                + "\n"
                + "- A plugin declares what it needs, and that list is approved at install time.\n"
                + "- What a plugin contributes appears in the same places as the built-in equivalents, marked "
                + "with the plugin it came from.\n"
                + "- A project records the plugins it depends on. Opened on a machine that is missing one, it "
                + "states which plugin is missing and what in the project uses it.\n"
                + "- A plugin installed at a different major version from the one the project was made with is off "
                + "for the project until Rescan in Project ▸ App records the installed version.",
        },
    },
} as const;
