# Verify and ship

A clean `story_apply` says the rows are well formed. It does not say the game plays well. Verify in
four layers, cheapest first, and do not build until all four are clean.

## 1. Lint

`lint` runs every project rule (story, interface, blueprints, assets, variables, localization…) and
returns findings, errors first, 150 to a page. `lint {severity:"error"}` shows only errors.

- The answer opens with a count per rule over the whole report (`byRule`). Read it first: one rule
  with hundreds of findings (`assets/unused` on a skeleton project) fills the page and hides the rest.
- Narrow with `rule`: an exact id (`lint {rule:"story/dead-end"}`) or a category prefix ending in `/`
  (`lint {rule:"story/"}`).
- When the answer has a `nextCursor`, call `lint` again with `cursor` set to it and the same filters
  for the next page. After you change the project, start again without a cursor.
- Messages are in English with their rule id, whatever language the author's Studio is in. When you
  tell the author about one, name the rule id: their lint panel shows the same finding in their
  language.

- **Fix every error.** A build refuses a project with lint errors.
- Read every warning; fix the ones your work caused. Common ones and what they mean:

| Finding | Meaning | Action |
|---|---|---|
| `story/stage-object-missing` (error) | A row acts on something not brought on in its scene | Add the `/show`, or write `name=` on the `/show <asset>` |
| `story/declared-never-shown` | A picture created but never revealed | `/show <name>` it, or remove the `/image` row |
| `story/stage-object-duplicate` | The same name created twice in a scene | `/swap` the existing one |
| `story/background-unchanged` | A `/bg` repeats the picture already on screen | Drop the row or its transition |
| `story/ending-name-duplicate` | Two endings share a name | Rename one |
| dead end / unreachable scene | A scene with no way out, or none in | Add the `/jump` or `/ending`; jump to it from somewhere |
| `assets/unused` | An asset the usage index finds no use of | Expected for the skeleton's demo images. Before deleting one, `asset_usage {asset}` must show no use at all; otherwise list it for the author |
| `variables/unused` | A variable nothing reads | Expected for the skeleton's `Honest` once its scenes are rewritten |
| `ui/empty-behavior` | A control with no behaviour | Ships with the skeleton (about three dozen); not yours unless you added the control |
| `story/input-action-missing` | `/waitinput` etc. naming an input action that does not exist | Pick one from `story_targets` |

## 2. Tests

`test` runs a built-in test headlessly:

- `test {id:"narraleaf-studio:route-coverage"}` - every scene can be reached from the entry scene.
- `test {id:"narraleaf-studio:reachable-endings"}` - every `/ending` can be reached.
- `test {id:"narraleaf-studio:project-diagnostics"}` - a general health check.

A scene the coverage test cannot reach is usually a missing `/jump`, a jump inside a branch that can
never be true, or a leftover skeleton demo scene (`scene_delete` it once nothing jumps to it).

## 3. Playtest

`playtest_start` opens the game in Dev Mode. With `scene` (and optionally `row`) it starts there;
without, it starts as a player would, on the splash and title.

The Dev Mode window you open is yours while it runs. The author sees it and can watch, but not click
or type in it, and closing it only hides it; the status bar says an agent is using Dev Mode and shows
it again. With **Follow the agent's edits** off it opens off screen. They are asked before stopping
it. When the author has a Dev Mode window of their own open, `playtest_start`, `playtest_stop` and
every act on the game are refused: ask them to close it, and do not work around it. Studio stops yours after **5 minutes
without a playtest call**: when a call says Dev Mode is not running, `playtest_start` again. The
author starting Dev Mode themselves takes it back.

The author can also press **Take over** on the window's notice. Dev Mode is then theirs and you are
paused: every playtest call and every write is refused with `paused`, saying the author took over.
Stop there and wait until the author tells you to continue; do not start Dev Mode again before
that. They resume you from Studio's status bar, or with **Continue** in the Dev Mode window, which
also hands Dev Mode back to you as it is: your next playtest call goes on in the same game, which the
author may have moved. Read tools keep working, and the game and the project
may have changed, so look again before you go on.

How the playtest tools behave:

- `playtest_start {scene}` returns once the scene's first line is shown in full, and names that line
  (speaker and text); from the title page it returns when the page is up.
- `playtest_advance {steps:N}` reads on **line by line**. One step is one line: a click on the line
  shown in full, then a wait until the game is at rest on the next line, finished typing. Rows with
  no line (`/show`, `/sound`, `/bg`, a transition) are not steps; the call waits them out. When it
  returns, the line it names is exactly the one on screen, whole, so a screenshot right after shows
  it - no need to pause between calls.
- A `/wait click` row stops the story with no line on screen until the player clicks: the answer
  says so (`waitingForClick`), and the next step clicks through it - it counts as one step.
- Rows with no line are waited out: a timed `/wait` for its length, a `/video` the story waits on for
  as long as the call allows (about two minutes). When one is still running at the end of the call,
  the answer says so (`pausedBy`: `video` or `timed`) - call `playtest_advance` again to keep waiting,
  or skip a video as a player can with `playtest_key {key:"Space"}`. An ending the story reaches
  after a call ran out is reported by the next call.
- It stops early at a choice menu, when a click does not move the game, when no line comes up for
  10 s with nothing holding the story (an input the scene asks for), and at an **ending**: the answer names the ending reached (`Read on
  3 line(s) and reached the ending "Sunrise"`) and the page the game went to - the project's ending
  page, or the title page when it has none (the skeleton has none). That is the run finished, not an
  error.
- `steps` past an ending are simply unused, and the click that ends the story leaves its last line:
  to screenshot a route's last line, advance one step at a time near the end.
- Every result names the line it is on (and a menu's options), so take a `playtest_screenshot` only
  when you need to see the picture. It shows what the player sees - the stage with its Game UI and
  any page or layer open over it (a backlog or settings page opened in game, a Confirm dialog);
  `view: "stage"` gives the stage alone, as a save thumbnail shows it - with its text in a fallback
  typeface, so check the project's fonts in the default view.
- Every result also lists the errors and warnings Dev Mode has reported in this run, newest first,
  with the scene and row (or the page) each came from (`issues`) - the same ones the issue strip at
  the top of the Dev Mode window counts. Read them: a warning there is usually a blueprint input left
  unwired or a node that needs a running game.
- `playtest_advance {choice:K}`: K is **1-based** in the order the options are shown (1 is the top
  one); the pick counts as one step. `playtest_advance` does nothing on the title page: start from a
  scene.
- A failing `playtest_screenshot` fails within about 15 s and says why; when it says the window is not
  responding or drew no frame, call `playtest_stop` and then `playtest_start`.

### Pressing the interface

`playtest_click`, `playtest_hover` and `playtest_key` act on the running game the way a player's mouse
and keyboard do, so every button you wired can be exercised, not just looked at:

- `playtest_click {element}` clicks an element on screen: a page's button, a row of a list, a button
  on the Confirm layer, a quick-menu button on the stage. `element` is the id, a path of names
  (`Title / Menu / Start`, the page name allowed first), a name unique on screen, or the words the
  button shows (`"New game"`). Add `surface` to narrow it to one page or layer.
  - A name two elements share is refused with both listed (path and id): call again with the id.
  - An element drawn several times - the rows of a save list - needs `index`, counted top to bottom,
    then left to right (`playtest_click {element:"Slot", index:2}`).
  - An element under something else (a page under the Confirm layer, a button behind a transparent
    box) is refused, naming what covers it: that is what a player would have pressed.
  - `at: {x, y}` aims inside the element's box, as shares from its top-left (0-1); the centre by
    default. `{x:0.8, y:0.5}` on a slider sets it near its top end.
- `playtest_hover {element}` rests the pointer on an element without pressing: its hover look and
  On Mouse Enter graph run. The next hover or click leaves it, as a mouse does.
- `playtest_key {key}` presses a key through the game's own input handling, so input actions bound
  to it fire and the focus navigation answers it: `ArrowDown` moves the focus to the next control,
  `Enter` or `Space` presses the focused one, `Escape` goes back or dismisses a layer, `Tab` /
  `{key:"Tab", shift:true}` steps through controls. `rightClick`, `wheelUp` and `wheelDown` are the
  pointer gestures that aim at no element (by default right click opens the menu and wheel up the
  backlog). `ctrl`, `alt`, `meta` hold a modifier; `{key:"Control", holdMs:2000}` holds a key down
  (skip, a long press).
- `playtest_variables` lists the saved and persistent variables as the running game holds them -
  what the story and the screens have written so far, which `variables_list` cannot tell you.

Each answer says what was done, what changed - pages and layers that opened or closed (`now showing
"Load"`), a story starting, the line on screen, the words on an open page (a chat message appended),
variables that took a new value - and which surfaces are on screen now. An answer waits for the
blueprints the act started (a Delay, a Wait For Layer) to finish, up to about 8 s, and says so when
one is still running. "Nothing visible changed" means the element does not answer that press, or
changed something not on screen (a setting): check with `playtest_screenshot` and
`console_read {channel:"blueprint"}`.

Verifying a button, the recipe:

1. `playtest_start` (no scene) to begin on the title page, or `playtest_start {scene}` for the Game
   UI's buttons.
2. `playtest_click {element:"Start"}`; the answer should say a story started. For a button that opens
   a page: `now showing "<page>"`.
3. `playtest_screenshot` to see the page it opened.
4. On a Confirm: `playtest_click {element:"<button words>", surface:"Confirm"}`, and read what the
   choice did.
5. Back out with `playtest_key {key:"Escape"}` or the page's own Back button, and check the answer
   says the page closed.
6. For hover looks, `playtest_hover {element}` then `playtest_screenshot`.

**Sweep the page after every structural change.** When you have added, resized, re-parented or
reordered elements, or a blueprint now shows or hides a panel, open the page in the game and
`playtest_click` every control on it, one by one - each button, each slider, each toggle, the page's
own Back and Title. A press that is refused names what covers the control (a transparent full-screen
container is the usual culprit); a press that lands but says "Nothing visible changed" on a control
that should visibly react needs a `playtest_screenshot` to tell. Do not sign off a page because its
screenshot looks right: a covered page looks exactly like a working one.

A save slot: start a scene, read on a few lines, open the save page (the quick-menu Save button, or
`playtest_key {key:"rightClick"}` for the menu), `playtest_click {element:"<slot>", index:1}`, then
`playtest_screenshot` to see the slot filled; load it from the title page the same way.

For a look at a page that is not open in the game, `ui_screenshot {surface, element, state:"hovered"}`
(or `"active"`, `"focused"`, `"selected"`, `"disabled"`) draws one control in that state without
playing.

For each route:

1. `playtest_start {scene:"<first scene of the route>"}`.
2. `playtest_screenshot` - the opening frame: background, characters, music started (check the
   console if unsure).
3. `playtest_advance {steps:N}` (N lines) to the next moment that matters - a new background, an
   entrance, an expression change, a CG, a menu - and screenshot it.
4. At a menu, screenshot it, then `playtest_advance {choice:K}` for the option this route takes.
5. Continue to the `/ending`: one step at a time over the last lines, screenshot the last line, then
   one more step - the answer names the ending - and screenshot the page it landed on.
6. `console_read {level:"error"}` - any runtime error names the row or graph; fix and replay.
7. `playtest_stop` before starting the next route (or start the next one directly).

What to look for in each screenshot:

- [ ] the right background and sprites, at a believable size and position (a sprite is its pixel size
  times its character's entrance `zoom`; fix a floating or shrunken one with `character_upsert
  {id, entranceTransform:"framed"}`);
- [ ] the speaker's name and colour correct; the line fully inside the box, no overflow;
- [ ] the dialogue band readable over this background (contrast);
- [ ] the choice menu legible and not covering a face;
- [ ] nothing left on stage that should have gone (a forgotten `/hide`);
- [ ] placeholders where you expect them and nowhere else.

Write a one-line verdict per screenshot in the chat; fix and replay what fails.

### Playing every route to its end

Spot checks miss what only a whole playthrough shows - a row the story never gets past, an ending that
does not return to the title. For a game longer than a few scenes, drive each route from your working
folder with a small script: `playtest_start {scene}`, then `playtest_advance {steps: 50}` in a loop,
answering each menu with that route's option (`playtest_advance {choice}`), until the answer names an
ending; keep each answer's first line in a log. Run it in the background and watch the log rather than
your context. Then:

- "No line came up within 10 s" with no line and no menu on screen means the story is stuck on the
  rows after the last line it named: read them, simplify (one change per object inside a `/parallel`,
  a `d=` on an instant `/transform` followed by another), re-apply and run that stretch again.
- `playtest_start {scene, row}` resumes a long route near where it stopped instead of from the top.
- After the ending, check what it was meant to change: `playtest_variables` for the flags it set,
  then `playtest_screenshot` of the title for anything that should look different now.
- `console_read` lines carry UTC times: compare them with when your run started before blaming it.

## 4. Console

`console_read` returns Studio's recent console lines; filter with `level` (`error`, `warning`) and
`channel`: `build` (builds, and everything Dev Mode reports - the running game's errors land here),
`blueprint`, `lint`, `storage`, `agent` (your own calls), and `story` while a scene's editor is open.
Read it after each playtest and after the build.

## 5. Build

When lint has no errors, both tests pass, every route was played to its ending and the console is
clean:

`build {target:"current"}` builds for the platform Studio runs on (`windows`, `macos`, `linux`,
`web` for the others; `output` to choose the directory). It runs the same pipeline as Studio's Build
menu and returns the output directory. A NarraLeaf Player package (`.nlgame`) is built from Studio's
Build menu with the Player target; it is the same compiled site as the web export, wrapped for the
launcher. Its publisher ID, quick start choice and wide or large tile images come from
Project ▸ Settings ▸ NarraLeaf Player. It is refused when:

- the project is not trusted (`untrusted`) - the author must trust it in Studio;
- lint has errors - fix them;
- writes are off (`writes_disabled`) - building counts as a write.

A build can take minutes. Then `console_read {channel:"build"}` for warnings.

## 6. Hand-over report

Tell the author, in this order:

1. **What you made** - title, scenes and routes, endings, characters, pages restyled, behaviour
   added.
2. **Placeholders** - every placeholder asset, what it stands for, and its name, so they can replace
   it (in Studio, replacing an asset's file keeps every reference).
3. **For them to do in Studio** - leftover skeleton content you could not delete, files that need
   converting, the app icon, signing, anything you could not do with the tools.
4. **Translation and voice** - per language, how much is translated and how much is still
   `machine` awaiting their review (`localization_status`); per voice language, how many lines have
   a take, how many are approved, and which recordings are missing (`voice_status`, `voice_list
   {unlinkedOnly:true}`).
5. **How to run it** - the file to open, from the build result's `artifacts` (the `.app` or the app
   folder); an unsigned macOS build has to be allowed once in System Settings > Privacy &
   Security. Or press Play in Studio.
6. **Known limits** - anything you simplified from their script, and why.
