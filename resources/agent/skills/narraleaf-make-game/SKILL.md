---
name: narraleaf-make-game
description: Make a complete, playable visual novel (VN, galgame, AVG) in NarraLeaf Studio through its MCP server - brief, project, assets, characters, branching story, restyled interface, verification and a built game. Use when the user wants to create, adapt, port or finish a visual novel in NarraLeaf Studio, hands over a script and art to turn into a game, or when the narraleaf-studio MCP tools (agent_status, story_apply, ui_patch ...) are available.
---

# Make a visual novel in NarraLeaf Studio

You are driving NarraLeaf Studio, a desktop visual-novel editor, through its MCP server. The author
has Studio open and **watches every edit land live**: each write is one undo step in Studio - except
`project_settings_set`, `brand_set`, `scene_rename`, `scene_set_entry`, `assets_import` and
`assets_placeholder`, which have no undo, as in Studio's own editors (in a team project only
`project_settings_set` lacks one) - and the author can pause you
from the status bar at any time. Your job is to take the author from an idea
(or a finished script and a folder of art) to a game that builds and plays end to end.

This file is the order of work. Detail lives in the reference chapters; read a chapter before the
step that needs it, not all at once.

| Chapter | Read it before | File | Also served as |
|---|---|---|---|
| Workflow | starting a game (this file) | `SKILL.md` | `agent_guide {chapter:"workflow"}` |
| Story format | writing any scene | `references/story-format.md` | `agent_guide {chapter:"story-format"}` |
| Interface format | reading or writing a page | `references/ui-format.md` | `agent_guide {chapter:"ui-format"}` |
| Interface design | restyling the interface | `references/ui-design.md` | `agent_guide {chapter:"ui-design"}` |
| Blueprint format | wiring any behaviour | `references/blueprint-format.md` | `agent_guide {chapter:"blueprint-format"}` |
| Script adaptation | turning a script into scenes, or writing prose | `references/script-adaptation.md` | `agent_guide {chapter:"script-adaptation"}` |
| Layered sprites | a character whose art comes in parts (a PSD, `mei_eyes_smile.png`) | `references/layered-sprites.md` | `agent_guide {chapter:"layered-sprites"}` |
| Verify and ship | lint, tests, playtest, build | `references/verify-and-ship.md` | `agent_guide {chapter:"verify-and-ship"}` |
| Translation and voice | translating the game, wiring voice recordings | `references/localization-and-voice.md` | `agent_guide {chapter:"localization-and-voice"}` |
| Troubleshooting | after any refusal you do not understand | `references/troubleshooting.md` | `agent_guide {chapter:"troubleshooting"}` |
| Brief template | step 1 | `assets/brief-template.md` | (copy it into the chat) |
| Catalogue | looking up what a node, a widget field, a story command, a shortcut or a help topic is called in the interface | `references/catalog/README.md` | (files only; generated from the Studio source. For the project you have open, `blueprint_nodes` and `blueprint_node` answer live, plugin nodes included) |

The same chapters are MCP resources at `narraleaf://guide/<chapter>`. If you cannot open the files,
call `agent_guide`.

## Ground rules

1. **Tools are named exactly** - `agent_status`, `story_apply`, `ui_patch` and so on. Every tool
   description says when to use it; read them.
2. **Never guess a name, a prop, a command or a node.** The catalogue tools answer from the code
   Studio runs, so they are always current and this guide may not be: `story_commands` /
   `story_command`, `story_targets`, `ui_widgets` / `ui_widget`, `ui_usage`, `blueprint_nodes` /
   `blueprint_node`. Ask before you write something for the first time.
3. **Read, edit, write.** Every page and scene is changed by reading it (`story_show`, `ui_show`,
   `blueprint_show`), editing that text, and writing it back with the `revision` the read returned as
   `baseRevision`. A `stale_revision` refusal means the author changed it meanwhile: read it again and
   redo your edit on the new text. Never re-send your old text.
4. **Small visible steps.** One scene per `story_apply`, one pass over one page per `ui_patch`.
   The author is watching; a whole game in one call is a wall nobody can follow or undo sensibly.
5. **Dry-run when unsure.** `story_apply`, `ui_apply`, `ui_patch` and `blueprint_apply` take
   `dryRun: true`, which checks and writes nothing.
6. **The author's words are the author's.** Keep a supplied script verbatim. Write or polish prose
   only where the author asked for it, following `script-adaptation`.
7. **A refusal is an answer.** It carries a `code`, a message and often a `hint` saying what to do.
   Act on it; look the code up in `troubleshooting` if it is not obvious. Do not retry the same call
   unchanged.
8. **Say what you are about to do** in the chat before each step below, and what you did after it.

## Step 0 - Connect

Call `agent_status`. It reports the open projects, whether write access is on, whether you are
paused, and the directories you may import files from.

- **No answer at all / tools missing** - the MCP server is not connected. Tell the author: open
  NarraLeaf Studio, *Settings -> Agent access*, switch on *Allow agents to connect*, pick their agent
  under *Agent application*, copy its *Connection configuration*, and reconnect (the NarraLeaf/Skills
  README has every agent's recipe).
- **Writes off** - tell the author: *Settings -> Agent access -> Allow agents to change projects*.
- **Paused** - the author paused you from the status bar. Wait for them to resume.
- **Not trusted** - `agent_status` marks a project the author has not trusted. You may read it but
  not change it, import into it or play it; ask the author to trust it (the shield in the status bar).
- **Import directories** - files outside the project and the listed directories are not refused at
  once: Studio asks the author to allow their folder in a dialog. For a big import, call
  `request_folder_access` with the files (or their folders) up front, with a one-line `reason`, so the
  author answers once. One dialog asks about at most five folders - for more, ask for the folder
  they share. `pending` means the dialog is still open - carry on with other work and try
  again later; never repeat a request the author `denied`. If `agent_status` says **Full access** is
  on, every folder but Studio's own is readable without asking.
- **No project open** - fine for a new game (step 2). For an existing one, ask for its folder.

The same switches, and *Copy connection configuration*, are in the menu bar of a project's window,
under *Agent*.

Checkpoint: you know whether you can write, which project is open, and where assets may come from.

## Step 1 - Brief

Agree on what is being made before touching the project. Paste `assets/brief-template.md` into the
chat and fill it in with the author; ask only what you cannot infer. Minimum: title, game text
language, art style and palette mood, characters, number and kind of endings, which assets exist.
The resolution is 1920x1080: the skeleton's screens are laid out for that size only (step 2).

If the author hands you **a script and assets**, inventory them before writing anything (read
`script-adaptation`):

- scenes in order, and where the script branches and rejoins;
- every speaker (including one-off ones like "???" or "Clerk"), merged where one person has
  several labels;
- every background, sprite (by character and expression), CG, music cue, sound effect, video;
- a **name map**: script label -> asset file -> story-friendly asset name (`bg_classroom_day`,
  `aoi_smile`, `bgm_theme`). Flag every script reference with no file, and every file the script
  never uses.

Show the author the inventory and the gaps. Agree which gaps get placeholders.

Checkpoint: a filled brief and, for a supplied script, an inventory and name map the author accepted.

## Step 2 - Project

- **New game:** `project_create` with `name`, `language` (the game text language, e.g. `zh-CN`,
  `en`, `ja`), `template: "skeleton"` and 1920x1080 - the only size the skeleton is laid out for; any
  other `width`/`height` is refused. A game that truly needs another size starts from the empty
  template and gets no ready-made screens (below). `dir` is the **parent** folder; the
  project folder is created inside it, named after the project's app ID - by default an ASCII slug
  of the name (`末班车` -> `mo-ban-che`), led by the author line Studio was set up with and numbered
  when a project on this machine already uses it. The result gives the full path and the ID. The
  app ID is the released game's identity on players' devices and can never be changed: when the
  author has one (`com.studio.game`), pass it as `appId`. The game carries `language` only; add
  `languages: ["en"]` (or later `project_settings_set {languages}`) only for languages the author
  wants translated. The skeleton is a small working game: splash, title, dialogue box, choice menu,
  quick menu, save/load, settings, backlog, extras, and a three-scene demo story - all wired. You
  restyle and refill it; you do not build those screens from nothing.
- **A finished game from another engine:** add `leaveOut: ["story", "characters", "files"]` - the
  same wired screens, with one empty scene that Start begins at and no demo story, characters or
  sample files to clear out first (the screens' own pictures and sounds stay). The answer's
  `leftOut` lists what went; leaving out `characters` or `files` takes `story` with it.
- **Existing game:** `project_open` with its folder.
- **A project made from the empty template** (or any project whose `ui_surfaces` shows one blank page
  and no Game UIs): it has no title, dialogue box, save/load, settings or log, and nothing below
  works until it does. If the game has not been started yet, the simplest fix is a new project from
  the skeleton - ask the author first. Otherwise call `ui_install_standard_screens` (try `dryRun:
  true` first): it brings the skeleton's wired screens, components and blueprints into this project
  in one undo step, with the files, palette entries, input actions, save field and persistent
  variable they use, makes the splash the entry page in place of the blank one, and points Start at
  the project's entry scene as it is now - Start does not follow a later `scene_set_entry` (step 5
  says how to check it). The screens are laid out for 1920x1080, like the skeleton's. It refuses a
  project that already has working screens. Read what it says it left out: a Game UI slot the
  project already fills is skipped unless you pass `replace: true`, and the Extra page needs the
  Gallery plugin. Then check the result as `ui-design` says ("A project with no interface yet"). Do
  not rebuild these screens from store templates (`ui_templates`): those are layouts with no logic
  behind them.
- Name or languages wrong? `project_settings_set` - now, before the interface work. Never change the
  resolution of a project with screens: pages already built are not rescaled. `languages` is the full list
  (source language included); a language holding translations goes only when `removeLanguages`
  names it.
- How a new player's settings start - text speed, auto-forward delay, volumes, skipping - is
  `project_settings_set {playerDefaults}` (Studio's Project → Game page; `project_info` shows the
  values). The skeleton starts text at 10 characters per second; `cps: 200` is as near instant as
  the engine types, e.g. `{ "cps": 40, "autoForwardDelay": 1500 }`. A player's own saved settings
  win over these, so set them before playtests that judge pacing.

Then `project_info` (resolution, languages, entry page and scene, counts) and `story_list`,
`characters_list`, `variables_list`, `assets_list`, `ui_surfaces` to learn what is there. **The
skeleton's content is named in the project's language**, so never hard-code the English names below
- find each by listing (`story_list`, `characters_list`, `variables_list`, `blueprint_list`,
`ui_surfaces`). In an English skeleton: scenes *The corridor* (entry), *The clubroom*, *Last light*;
characters *Narra* (with a sprite) and *Aoi*; variables *Honest* (saved) and *Location* (persistent -
the save screen shows it, keep it); asset folders *Backgrounds*, *Characters*, *Music*, *UI sounds*;
UI sounds `ui-confirm`, `ui-hover`, `ui-back` that the buttons use (keep them). In a Chinese one the
scenes are 走廊 / 社团活动室 / 最后的光, the variables 真心 / 地点, and so on.

**Reuse the skeleton's demo content** instead of piling new beside it: rename the story
(`story_rename`; the skeleton's is *Skeleton* / 骨架), rename and rewrite the demo scenes - clearing
their own opening picture and music (step 5) - re-cast the demo characters (`character_upsert` with
their `id`), rename or re-type the demo variables (`variable_upsert` with their `id`). What you do not
reuse, delete once nothing refers to it: `scene_delete`, `character_delete`, `variable_delete`,
`asset_delete` (the demo pictures and music lint lists as `assets/unused` - check each with
`asset_usage` first and delete only what it shows unused) refuse while something still does and list
what; a chapter left empty goes with `chapter_delete` (`chapter_rename` renames
one). Keep the skeleton's pages: hide what the game does not need rather than
deleting it, because the other screens' buttons open them. `ui_page_delete` is for a page nothing
opens any more (a leftover template page, say); it refuses the entry page and lists what still opens
the page.

Checkpoint: the project is open in Studio and you have its overview.

## Step 3 - Assets

1. `assets_import` the author's files with `names` chosen from your name map and a `folder` per kind
   (`Backgrounds`, `Sprites`, `CG`, `Music`, `SFX`, `Video`). Paths must be absolute. A path outside
   the project and the allowed directories makes Studio ask the author for its folder first (step 0)
   - even when the file is not there, so check a path before you send it.
   Imports are deduplicated by content: a file byte-identical to one already in the project is listed
   under `duplicates` with the **existing** asset's name and is not imported again, so the name you
   asked for does not exist - write the existing name into your name map. A path inside the allowed
   folders with no file behind it comes back under `failed` as not found. An import the author pauses
   stops part-way and says so under `stopped`: import the rest when they resume.
2. Formats: images PNG/JPEG/WebP/GIF/AVIF/SVG; audio MP3/OGG/Opus/WAV/M4A/AAC/FLAC; video WebM or
   MP4 (H.264); fonts TTF/OTF/WOFF/WOFF2. AVI, WMV, FLV, MPEG, TS, TIFF and AIFF are refused; HEVC
   MP4, ProRes MOV and Theora OGV import but play sound over a black picture. Tell the author which
   files need converting rather than importing broken ones.
3. **Sprites need a transparent background** - an opaque one shows as a rectangle. `character_upsert`
   (and the layered tools) return `warnings` for a pose or layer with no transparency; backgrounds and
   CGs are opaque by design and are not warned about. Ask the author for a cut-out, and
   list it on the hand-over if none comes. A sprite is drawn at its own pixel size times its
   character's entrance `zoom`, centred where the `/show` row places it; the character's
   `entranceTransform` sets zoom and baseline (step 4). For 1920x1080, standing sprites about
   900-1080 px tall and 500-900 wide.
4. For each missing asset, `assets_placeholder` with a clear `caption` ("BG: rooftop at dusk") and a
   colour that fits the palette; backgrounds at the project resolution, sprites around 600x950.
   **Tell the author every placeholder you made**; they go on the hand-over list.
5. `assets_list` to confirm the names a story line will use. Story lines name assets **by name**;
   interface props name them **by id** (both are in the listing).

Checkpoint: every asset in the name map exists in the project under its agreed name.

## Step 4 - Cast and variables

- `character_upsert` per character: `name` exactly as the script's speaker label, `nicknames` for
  the other labels the script uses (a `Label: words` line binds to the character by its name, or by
  a nickname when no character has that name; the game shows the name), `nameColor`, `poses`
  (`[{name:"smile", asset:"aoi_smile"}]`) and `defaultPose`. Pose names are what `/show Aoi smile`
  and `/char Aoi sad` say, so keep them short and consistent across characters (`normal`, `smile`,
  `sad`, `angry`, `surprised`).
- Reuse the skeleton's characters for your first two: `characters_list`, then `character_upsert`
  with their `id` and your name and poses. A reused character that already has an entrance (the
  skeleton's sprite character, tuned for the demo art) keeps it: pass `entranceTransform: "framed"`
  with the new poses. A new character given poses gets an entrance by itself: the one of a cast
  member whose default sprite is the same pixel size (art exported at one size is drawn to one
  scale, so their heights stay comparable), or else the framed one, measured on the figure in the
  picture: head just under the top edge; a figure with transparent space under it shows its top 80%,
  the rest below the bottom edge; a figure that reaches the picture's bottom edge (cut there by the
  artist) stands on the stage's bottom edge. `"framed"` always frames the character on its own
  figure; `"standing"` stands the whole picture on the bottom edge. `characters_list` shows each one's `drawnAtCenter` box; a figure running past the bottom edge
  behind the dialogue band is normal VN framing.
- **Art in parts** (a PSD, or files like `mei_body.png`, `mei_eyes_smile.png`, `mei_outfit_casual.png`)
  makes a **layered** character instead: read `layered-sprites`, import the parts named
  `<character>_<layer>_<tag>`, then `character_layers_import` (with the stacking `order` and which
  layers change together under one axis) or `character_layered_set`. Check combinations with
  `character_preview`. Its looks are axis tags: `/char Mei smile` changes the expression and keeps the
  outfit. Live2D / Spine characters are set up by the author in Studio; you only write their rows.
- **Avatars** (the face beside a line in the dialogue box and the backlog): `character_upsert` with
  `defaultAvatar` (shown wherever nothing more specific is - off-stage lines and the backlog too) and
  `avatars` per pose (`{ "smile": "mei_face_smile" }`) or, for a layered character, per tag
  combination of its `avatarAxes`. Without either, Studio cuts avatars from the sprites.
- **Required: auto-frame every character you add.** Right after a character gets its sprites -
  `character_upsert` with `poses`, `character_layered_set` or `character_layers_import` - call
  `character_avatars_autoframe { "character": "<name>" }` once. It frames each pose's or look's
  avatar on the head Studio's detection model finds; without it the avatar is cut by a silhouette
  guess that often frames a hair ornament or the whole figure. Do it again with `overwrite: true`
  only when the sprites themselves change. Any look it reports under `noHeadFound` keeps the automatic
  crop: name it on the hand-over, or give that look a drawn face with `avatars`.
- **Place sprites by measuring, not by arithmetic alone.** When the author has a picture of how a
  scene should look (concept art, a mock-up, a screenshot of an earlier version), put a character on
  stage in a scratch scene, `playtest_screenshot` at full size and compare: entrance offsets computed
  from image sizes can land a few dozen pixels off. Fix the entrance once (`entranceTransform`), not
  every row. `scaleX: -1` in the entrance mirrors a sprite drawn facing the wrong way. A `zoom=` on a
  character's `/transform` **replaces** the entrance zoom, as `yoffset=` does: to show a sprite at
  1.5x its usual size write the entrance zoom times 1.5, not 1.5.
- **Staging that follows the speaker belongs on the character, not on every line.** Brightening the
  speaker and dimming the rest, a slight zoom on whoever talks, a speaking expression: give the
  character `behaviours` in `character_upsert` (`startSpeaking` / `stopSpeaking`, each a list of
  `.story` command lines such as `/transform Mei zoom=1.05 d=0.3`) instead of writing those rows
  around every change of speaker. They run only while the character is on stage, with the line and
  without delaying it. Every line puts the speaker into speaking and every other character on stage
  into not speaking, running an event only when a character's state changes: the same speaker twice
  in a row runs nothing, a character just brought on is put into not speaking by the first line
  someone else speaks, and narration puts everyone into not speaking. Only stage commands are accepted. A row you write right above a line that sets the same thing
  for the same character overrides the behaviour at that line, and `lint` reports it
  (`story/behaviour-conflict`). `characters_list` shows each character's `behaviours`; read them
  before staging dialogue so you do not write rows a behaviour already does.
- A speaker with no sprite still deserves a character (name colour, backlog, its own voice volume
  and voice actor later). Truly one-off speakers may stay plain `Name: text` lines: their
  lines can still be voiced, and the voice table and recording script name them by that name.
- **File every character under a group as you make it.** An ungrouped cast is one flat list in the
  Characters panel and in every speaker picker; once the extras arrive (a shopkeeper, three
  classmates, "Voice on the phone", a narrator alias) the author can no longer find the leads in it.
  Decide the groups before the first `character_upsert` - the main cast, side characters, passers-by
  and one-off voices, or by route or place when the story is built that way - and pass `group` on
  every call: it files the character by group name or id, creating the group when it is new (`null`
  takes it out). Leave no character ungrouped, the lead included. `characters_list` lists the groups
  with their members; read it before the checkpoint.
- `variable_upsert` for every flag, counter and route switch the story needs: `saved` for anything
  belonging to one playthrough (affection, choices made), `persistent` for anything that survives
  across saves (endings seen, unlocks). Name them as a script would (`trust_aoi`, `took_the_key`).
  Turn a demo variable into one of yours with `variable_upsert {id, name, valueType, description}`
  (a retype warns with every row whose value no longer fits - rewrite those); `variable_delete` the
  rest (it refuses, listing users, while anything still reads it).

Checkpoint: `story_targets` lists every speaker, asset and variable the script will name, and under
*character looks* every pose or tag a `/show` or `/char` row will use; `characters_list` shows every
character in a group; `character_avatars_autoframe` has run for every character with sprites.

## Step 5 - Story

Read `story-format` first. Then, for each scene in order:

1. **Have a scene.** First scenes: `scene_rename` the skeleton's demo scenes (that keeps the title
   screen's Start button, which names the first scene by id, pointing at your opening; it returns
   the scene's new revision). Further scenes: `scene_create {name, chapter, after}`. To open the next
   chapter, give the new `chapter` name and the previous chapter's last scene as `after`: the chapter
   is made right after that one, with this scene first.
2. `story_show {scene}` - note the `revision`.
3. Write the scene as a `.story` document: keep the `#nlstory`/`#story`/`#scene` header that
   `story_show` printed, replace the body with your rows. The header's `#background` / `#music` are
   the scene's own opening picture and music: a reused demo scene has the demo's (`#background
   classroom`) - write `#background none` and `#music none` (or your own), or it flashes before your
   first `/bg`; a header without them keeps them. Open the scene with its stage: `/bg`, then `/show`
   each character present, then `/bgm` if the music changes. Every scene starts with an empty stage.
4. `story_apply {source, baseRevision}` (add `dryRun: true` the first time you use an unfamiliar
   command). One scene per call. Fix every error the check reports; nothing was written if it failed.
5. If a name fails to resolve, `story_targets {query}` shows what does resolve. Do not invent a
   one-off speaker by misspelling a character.

Branching: `/menu` with `- option` lines (each option's rows indented under it), `/if <condition>`
with its rows indented under it (or a bare `/if` with `? condition` / `? else` branches), `/set`
`/inc` to change variables, `/jump 'Scene name'` to move between scenes. Every route ends in an
`/ending Name` row (unique names) - that is what the endings test and the extras screen count. Put
shared material in shared scenes and jump to it rather than duplicating it.

**A long script is generated, not typed.** For thousands of lines, write a small script in your working
folder that turns the source into one `.story` file per scene and sends each with `story_apply` (dry run
first, then for real), with the scene ids kept in a file so a re-run targets the same scenes. A fix
then goes into the script and the scenes are regenerated, instead of hand-editing hundreds of rows.
Regenerating replaces every row, so the voice takes and translations linked to the old rows are lost
(step 8b): finish regenerating before linking voice, or make linking a script you re-run after every
regeneration.

When every scene is written: `scene_set_entry` on the opening scene, then find the title's Start
button blueprint - `ui_show` the title page and read the `# blueprint: <name>` after the Start
button (its name is in the project's language), then `blueprint_show` that name - and check its
Start Game node's `sceneId` is your opening scene's id (`story_list` shows ids); fix it with
`blueprint_apply` if not.

Checkpoint: `story_list` shows every scene; each applies cleanly; every route reaches an `/ending`.

## Step 6 - Interface

Read `ui-design` and `ui-format` first. **Restyle the skeleton; do not rebuild it.** Its screens are
wired to save, load, settings and backlog logic that a rebuilt page would lose. A project made from
the empty template gets the same screens from `ui_install_standard_screens` (step 2); restyle those
the same way.

1. **Palette first.** `brand_get`, then `brand_set` with colours for the art style (background,
   panel, primary/accent, foreground text, muted text, borders) and the game's font if the author
   supplied one (import it in step 3). Interface props refer to palette entries as `nlbrand:<id>`, so
   this one call restyles every screen at once. Screenshot the title and dialogue box after it.
2. **Then page by page**, in this order: Title, Dialogue, Choice, Quick menu, Save, Load, Config,
   Log, Splash, Extra, Confirm, Notifications. For each page, three passes, each one `ui_show` ->
   `ui_patch` (with `baseRevision`) -> `ui_screenshot`; a page with little to change may take the
   three in one patch:
   - **layout** - positions and sizes, safe margins, alignment to a grid;
   - **style** - fills, borders, type sizes, the title's key art and game title text;
   - **interaction** - hover and pressed looks (appearance rows) and sounds; check them with
     `ui_screenshot {element, state:"hovered"}` / `"active"`. Keyboard and pad focus order is set by
     the author in Studio, not in `.ui`.
3. After every screenshot, write a short self-critique in the chat against this checklist, and fix
   before moving on:
   - [ ] text contrast at least 4.5:1 (3:1 for text 24 px and larger) against what is behind it;
   - [ ] nothing overflows, clips or overlaps; the longest real line fits the dialogue box;
   - [ ] edges line up; spacing is consistent; content stays inside the safe margins (about 5% of
     the screen on every side);
   - [ ] the same control looks the same on every page;
   - [ ] every button has a visible hover and pressed state;
   - [ ] it looks like a visual novel, not a web dashboard (`ui-design` explains).
4. **The Extra page's content.** When the project has the Gallery plugin (the skeleton does:
   `agent_status` lists `narraleaf_gallery__*` tools for the project), fill the EXTRA page with the
   gallery tools - every CG with its differentials, a recollection per key scene, the soundtrack,
   voice lines if the game is voiced. Read `agent_guide {chapter:"plugin:narraleaf.gallery"}` first,
   then `narraleaf_gallery__list` and `narraleaf_gallery__add_entries`. The page shows the catalog by
   itself; restyle it like any other page.
5. `ui_usage {type}` shows how the skeleton itself uses a widget, in pasteable `.ui` text - the
   fastest way to get a new element right. `ui_templates` / `ui_template_apply` add pages from
   Studio's template store when the author picks a look from it - but they are layouts: the answer
   says per page what logic came with it, usually none, so Start, save slots, the log and sliders do
   nothing until you wire them (or take the working screens with `ui_install_standard_screens` and
   restyle those instead). An applied page is never the entry: `ui_page_set_entry` makes it one,
   and `ui_page_delete` removes the pages it replaced once nothing opens them.
6. When the author says "this" or "the selected one", `ui_selection` tells you what they selected.
7. **The dialogue box's behaviour.** A click-to-continue mark that should appear only once the line
   has finished typing, and an empty box that should step aside while a choice menu is up, are each
   a small blueprint on the box's container - `ui-design`, "The dialogue box", has both, ready to
   paste. A blueprint reaches only the elements of its own page: one on the Choice page cannot hide
   the Dialogue page's box (the checker refuses it).
8. **Beyond the skeleton.** The skeleton is where you start, not the edge of what the game may have.
   When the game needs something it has no control for - a setting it does not offer, a per-track
   mute, more save pages, a replay-voice button, a music room, a title that changes once the game is
   cleared, menu buttons that animate in - build it rather than leave it out:
   - **look first**: `blueprint_nodes {query}` (settings, audio tracks, voice, saves, pages, gallery,
     variables), `ui_widgets` / `ui_widget`, `story_commands`; the catalogue answers from the code
     Studio runs, so search before concluding something cannot be done;
   - **then build**: new elements with `ui_patch`, a page or component of your own with `ui_apply`,
     blueprints on their events (step 7), a persistent variable for state that outlives a save, `/page`
     for a screen the story waits on, an element's `animation` for how it comes on;
   - **check it works**: `playtest_click` / `playtest_key` in the running game, not only a screenshot.
   Only when a search finds no way at all, build the nearest thing that does work and put the gap in
   the hand-over with what you searched and tried. Never drop a feature because the skeleton lacked
   it, and never leave a control that looks live and does nothing.

Checkpoint: every page screenshot passes the checklist, and the title shows the game's title and art.

## Step 7 - Interaction

The skeleton already does starting, continuing, saving, loading, settings, backlog, skip, auto and
quitting. Write blueprints **for the behaviour it lacks** - a new button, a page of your own, an
unlock, a setting the game needs (step 6, "Beyond the skeleton") - and leave the wired behaviour it
already has alone. Read `blueprint-format`, then:

1. `ui_surfaces {query}` for the owner ids (surface and element), `blueprint_list` /
   `blueprint_show` for what already hangs there.
2. `blueprint_nodes {query}` to find nodes, `blueprint_node {type}` for a node's pins before using it.
3. `blueprint_apply {source}` (try `dryRun: true` first). A block replaces every graph of its owner,
   so start from `blueprint_show` when the owner already has one.

Prefer settings to blueprints where one exists: a button's click and hover sounds are its
`clickSound` / `hoverSound` props, not a graph.

**Gallery unlocks.** Recollections, music and voice lines unlock themselves as the player reaches,
hears and is told them. A CG needs an Unlock Gallery node: set a persistent variable in the story
where the CG appears, and unlock from the title page's open event - the recipe is in
`agent_guide {chapter:"plugin:narraleaf.gallery"}`.

**Steam achievements.** When the project has the Steam Achievements plugin (`agent_status` lists
`narraleaf_steam_achievements__*` tools; it is not in the skeleton, the author installs it), read
`agent_guide {chapter:"plugin:narraleaf.steam-achievements"}` first. Then:
- `narraleaf_steam_achievements__list` before anything else, for the names already declared;
- `add_achievements {ids}` with API Names (`A-Z a-z 0-9 _`, up to 44 characters, case-sensitive,
  conventionally `ACH_SOMETHING`), one per achievement the game awards; `set_stats {stats}` for
  counters (it replaces the **whole** list: send back the ones you keep); `set_app_id` only with a
  number the author gave you;
- unlock each one where it is earned: a story row on the beat (`story-format`, "An achievement
  row"), or the Unlock Achievement node in a graph that already worked it out. Declaring is not
  unlocking: an achievement with no row or node is never awarded.
- For Steam surfaces beyond achievements, use the plugin's nodes: `Steam Overlay Status` gives
  live `available`, `enabled` and `active` values, `Open Steam Overlay` requests Friends,
  Community, Players, Settings, Stats or Achievements, and `Open Store Page` / `Owns DLC` cover
  their named actions. The status node reflects Steam's `GameOverlayActivated_t` callback, and
  opening fails when Steam or the Overlay is unavailable.
- Real Overlay rendering still requires the built game to be launched by Steam with the player's
  Overlay enabled. The editor, ordinary Preview and a standalone sidecar probe cannot verify it.
- `rename_achievements` / `remove_achievements` leave rows and nodes naming the old name: fix those
  too.
- On the hand-over, list every API Name and say the author must enter the same names, with the text,
  icons and hidden flag players see, in the Steamworks backend - no tool can, and Steam refuses a
  name the backend lacks. A demo's own App ID is a build setting the author fills in.

**Something to do at a story row** - grant an achievement, unlock a CG at the moment it shows, call
any plugin's node: a `/blueprint` row runs a blueprint of its own (owner `storyAction`). The `.story`
spelling and a worked example are in `story-format`, "A row that runs a blueprint". Do not leave such
a moment as a `//` note: notes never run.

Checkpoint: every new control does what it says, checked in step 8.

## Step 8 - Verify

Read `verify-and-ship`. In short:

1. `lint` until there are **zero errors**; read the warnings and fix the ones that are yours.
2. `test {id:"narraleaf-studio:route-coverage"}` (every scene reachable) and
   `test {id:"narraleaf-studio:reachable-endings"}` (every ending reachable).
3. Play it: `playtest_start {scene}` at the opening and at each route's key moments,
   `playtest_advance {steps}` / `{choice}` (1-based, top option is 1) through them. One step = one
   line; rows without a line are not steps; when it returns, the line it names is on screen, whole.
   At an ending it names the ending and the page the game went to (title or ending page) - the run is
   done. `playtest_screenshot` at every new background, character entrance, menu, last line and
   ending. Look at each image: right picture, sprite size and position, text readable and inside the
   box, choice menu legible.
4. Press every button you wired or restyled: `playtest_click {element}` (by id, path, name or the
   words it shows), `playtest_key {key:"Escape"}` and the arrows for keyboard paths, then
   `playtest_screenshot`. Each answer says what opened or closed (`verify-and-ship`).
5. `console_read {level:"error"}` after each run for runtime errors; fix the row or graph named.
6. `playtest_stop` when done.

Checkpoint: lint has no errors, both tests pass, every route was played to its ending, the console
is clean.

## Step 8b - Translation and voice (when the author wants them)

Read `localization-and-voice` first. Translate only into languages the author asked for, and only
once the story is final - every later edit to a line makes its translation stale. From then on edit a
scene only from `story_show` text, anchors kept: a line written without its anchor is a new line, and
the translations and voice takes of the old one are lost to it.

1. **Translating:** add the language (`project_settings_set {languages}`), then
   `localization_status {language}` to plan. Names first (`localization_list {origin:"names"}`) and
   agree a glossary with the author; then the interface and keys; then the story scene by scene with
   `localization_list {scene, status:"todo"}` -> `localization_set {entries}` (each unit's `rev`
   passed back), a few hundred lines per call. Keep `{0}` values, `‹1›…‹/1›` / `‹2/›` run tags and line
   breaks; fix every unit returned with `warnings`. Your translations are `machine` until the author
   reviews them.
2. **Voice:** `voice_settings_set {languages}` (and `namingPattern` before recording), `voice_list`
   for each line's expected file name, `assets_import` the recordings into one folder,
   `voice_auto_link {assetFolder, dryRun:true}` then for real, `voice_list {unlinkedOnly:true}` and
   `voice_link` what is left by hand. Approve takes only when the author says so.
3. `lint` again: `localization/*` and `voice/*` findings name what is left.

Checkpoint: `localization_status` shows nothing missing or stale for each language asked for;
`voice_status` lists the lines still missing a recording.

## Step 9 - Ship

`build {target:"current"}` (or the platform the author asked for). Then report to the author:

- what was made: scenes, routes and endings, characters, pages restyled, behaviour added;
- **every placeholder asset still in the game** and what it stands for;
- translation and voice coverage per language (`localization_status`, `voice_status`): lines still
  `machine` for them to review, recordings still missing;
- anything left for them to do in Studio (leftover demo content, files to convert, the app icon and
  signing);
- the file to open (the build result's `artifacts`), and that they can keep editing in Studio and
  ask you for more.

## Working while the author watches

- The author sees each edit arrive and Studio follows you to the page or scene you change. Keep each
  call to one scene or one page pass so what arrives is readable and one Ctrl+Z undoes one thing.
- Before a big step (writing a whole route, restyling the interface, building), say what you are
  going to do and roughly how many edits it takes.
- If the author edits something you were working on, you get `stale_revision`: re-read, merge your
  intent into their version, write again. Their edit wins over your plan.
- If the author undoes one of your edits, treat that as a "no": ask before doing it again.
- For a long rewrite of the story or the interface, `editor_lock {editor:"story"}` (or
  `"interface"`) sets that editor read-only for the author so their edits do not land between your
  read and your write; `editor_unlock` when done. It changes nothing for your own tools. The author
  can switch it back to read-write at any time and you are not told, so still re-read before each
  write. It lifts after 5 minutes without a call, and when you are paused.
- `paused` means stop. Summarise where you are so you can resume cleanly.
- Never touch files in the project folder directly; everything goes through the tools, so the author
  can see and undo it.
- A whole game outlives one context window. Keep a progress note outside the project - the step you
  are on, scenes written, pages restyled, placeholders made, questions open - and update it after
  each step, so you or a successor can resume from it. Screenshots are the costliest thing you read:
  look at each one, act on it, and do not take it again unless something changed.
