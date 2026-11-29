# Story editor: interaction model

The rules the scene editor's keyboard and mouse behaviour derive from. Written down because every
one of them replaced something that did the opposite, and because the slash-command system builds on
top of them.

## The four rules

1. **Escape is one exit ladder, one rung per press. It never commits and never destroys.**
   Candidates first, then the slot; an open property editor is its own rung. Leaving an *edit* saves
   (it goes through history, so `Mod+Z` undoes it); leaving a *slot* keeps prose the author typed (a
   slot looks exactly like the narration row whose Enter opened it, and Escape on that row saves) and
   creates nothing from an empty line, a command line or a `#` line; closing an *inspector* keeps the
   row selected.
2. **The highlight is Enter's pointer.** Wherever a candidate is highlighted, Tab and Enter both take
   it — deliberately the same key. Where nothing is highlighted, Enter commits the line. This is why
   "must pick one" positions (command name, speaker name) highlight by default and "optional next
   step" positions (`k=` params) must not.
3. **Enter advances between rows. Tab advances within a row. Shift+Enter always ends the line and
   opens a blank one.**
4. **A line that resolves to nothing becomes an invalid row — never prose.** The author's text
   survives verbatim; preview skips it with an error diagnostic; the build refuses it.

## Key map

| | idle | text edit | insert slot |
|---|---|---|---|
| `Esc` | close inspector, if open | commit + exit | ① dismiss candidates, keep text ② prose → narration row; anything else → discard slot |
| `Enter` | text row → edit; action row → inspector (or its card-less op) | commit + new same-kind row (carries speaker); **narration → insert slot** | take highlight; else resolve line |
| `Tab` | indent (never into a condition or a choice, which hold only branches and options) | style strip: open it, else step into it | take highlight |
| `Shift+Enter` | blank row after last selected | commit + blank row after | `#` line → invalid row; else resolve line |
| `Shift+Tab` | outdent | style strip, entered from its far end | — |
| `Backspace` | one leaf action row → blank line, caret in it; anything else → delete | at an empty line: dialogue → insert slot, else delete + step back | empty slot → dismiss, step back |
| double-click | enter edit, native word selection preserved | — | — |

`Mod+Enter` was removed: it did exactly what `Shift+Enter` does, had no UI path, and was silently
downgraded to plain `Enter` inside the slot.

**The style strip is the "within a row" that rule 3 promises.** From a line being edited, `Tab` opens
the rich-text strip if it is collapsed — and *only* opens it, leaving the caret in the sentence; one
keystroke, one effect. Pressed again it steps in, landing on the first control that is not the
collapse chevron, because arriving on the way out of a thing you just asked to open is a trap.
`Tab`/`Shift+Tab` then cycle the controls in both directions, wrapping; the chevron stays in the
cycle, it is just never the arrival point. `Escape` is the ladder as always: an open colour palette
is its own rung and closes first with the strip keeping focus, then the line takes the caret back,
then the next `Escape` is the ordinary commit-and-exit. Nothing on that path commits the row.

Two things this costs, both load-bearing. Focus inside the strip has to hold `Tab`, `Escape`,
`Enter` and `Space` back from the global keybinding service — its `window` listener only stands
aside for *editable* targets, and a focused button is not one, so otherwise `Tab` re-nests the row
and `Enter` is `preventDefault`ed before the browser can turn it into a press. And every command
re-focuses the field internally (a mark needs a live selection), so each one has to hand focus back
to the control afterwards, or the strip works exactly once per visit.

There is no soft line break. `Enter` never inserts `\n` — rows are the line model.

**Narration is the exception to same-kind continuation.** A committed narration row cannot begin with
`/` (see Known gaps), so "narration begets narration" would strand the author in prose with no
keyboard path to an action. Its Enter opens the insert slot instead — the one surface where the next
line can stay narration, turn into an action (`/`), or a line of dialogue (`#`). Dialogue keeps its
successor (a back-and-forth wants the same speaker) and still demotes to the slot on Backspace, so it
is not a trap.

**An empty dialogue row answers the three triggers itself.** Typed as the first character of an empty
dialogue row, each opens a slot *in place of* that row, so `Escape` (or backspacing the trigger away)
gives the line back rather than leaving a row nobody finished:

- `@` (or `/`) opens the speaker's own actions, their name filled in. A verb their list does not have
  (`@bg`) is shown from the whole vocabulary instead of an empty menu, since the line commits it
  either way. `@@` asks for the whole vocabulary outright and leaves one `@` on the line; emptying the
  line narrows it again. Only the `@` alias doubles: with `/` as the trigger, `//` is the note.
- After a scoped slot commits, the caret goes back to a fresh line for the same speaker - unless the
  row holds rows of its own or moves the story elsewhere (jump, goto, break, ending, quit, label),
  after which a line of dialogue is never reached.
- `#` (or `＃`) opens the speaker picker: the row becomes the picked speaker's, opening a new paragraph.

**Narration takes a speaker where it stands.** Narration is dialogue nobody says, so it never has to
be deleted and retyped to become dialogue:

- `#` (or `＃`) typed at the very start of a narration row, written or empty, lands the words so far
  (without the `#`) and opens the speaker picker in place of the row. A pick turns the row into that
  speaker's line - same block id, text, formatting, translations (`textId`) and behaviour opt-out -
  with the caret back where the `#` went. `Escape`, backspacing the `#` away, or `Enter` with no
  speaker picked hands the narration back unchanged; it never becomes an invalid `#` row.
- The row menu's speaker submenu is offered whenever the selection holds a line; narration rows in it
  become dialogue spoken by the pick, dialogue rows change speaker, action rows are skipped. One undo
  step brings every row back.

**An offered row that is never used goes away.** The empty row Enter opens (and the one a scoped
action hands the caret back to) is the editor's offer. Leaving it without a word - `Escape`, an
arrow, a click elsewhere - removes it with no undo step of its own, so the scene does not collect
blank dialogue the build skips. While a row is open, its "no text" finding is not shown either: an
empty row the author is about to type into is not yet a problem.

**Card-less action rows run their own operation, not a placeholder inspector.** Conditions and their
branches have no card (`hasInspector`): the branch authors its condition inline on its header chip,
and the container only manages branches. So Enter on a branch adds a line inside its body — the common
next step when building an if/else — and Enter on the condition container folds it. Creating one never
opens a card either (`isInspectorFirstCommand` excludes them). It puts the caret where the container's
next line belongs instead: the option a menu was scaffolded with (its label, the same place the header's
`+` puts it), the first branch's body for an `if`, or the body of a loop/group/NVL block. Not a slot
*after* the container: that slot was drawn between the header and its first child while its line
committed past the whole container, so Enter in a menu looked like it had added a row outside it.

**Below an option or a branch is inside it.** A menu holds only options and a condition only branches;
the compiler passes over any other row under them without a word. So "insert below" (`Shift+Enter`,
the row menu) on an option opens the slot at the top of its body - with the option label's own
`Enter` adding the next option, that is the one keyboard way into an option. A paste or any other
insert whose position would land a plain row beside options or branches goes into the body of the
one above instead (`fitTargetForRow`).

On a branch row `Enter` already writes into the body, so `Shift+Enter` adds the next branch: the
fallback (`else`) under the last branch of a condition without one, otherwise an `else if` directly
below (on the `else`, just above it). A fallback opens its body; an `else if` opens its condition, and
`Enter` in that editor closes it with the new branch active and the keys back on the rows.

**An empty last line steps out of its block.** `Enter` on an empty slot at the very end of a body
writes nothing and goes one level out (`emptyLineEnterAction`). Out of an option lands at the menu's
own level, where the only thing a line can be is an option, so it becomes the menu's next option,
caret in its label; out of a branch is out of its condition; out of anything else reopens the slot
after that block. Anywhere else an empty line is still a blank row.

So a menu is written without leaving the keys: label, `Shift+Enter` into it, its lines, `Enter` on
the empty line for the next option, and `Enter` on an empty option to end the menu (it goes, unless
it is the only one, and the slot opens after the menu; `Backspace` still steps back instead). There
is no add line at the end of a menu - the header's `+` is the pointer's way to add one.

The keys are named where they act, in the placeholders: an empty option reads
「选项文本，⇧Enter 编写选项内容，Enter 结束菜单」, and an empty slot at the end of a body says what its
Enter does (「Enter 新建选项」, 「Enter 跳出条件」).

The condition command also answers to the word an author reaches for first: `story.command.<id>.alias`
is read by the parser and the menu search but never written, so `@如果` (ja `@もし`) finds and builds
`条件` while completion still teaches the label.

## The Backspace ladder

`Backspace` walks a row *down* one rung per press, the way it walks a character off a line: an action
row becomes a blank line, and a blank line becomes nothing.

1. A selected row that is not being edited is **replaced in place** by an empty narration row, caret in
   it. The row count does not change — it is a replacement, not a delete — and the swap is *one*
   history entry, so a single `Mod+Z` brings the action row back with its payload. `Escape` out of the
   fresh line keeps it (Escape never destroys), and blurring commits the empty narration row it already
   is.
2. That empty line is now on the rung text rows have always had: `Backspace` deletes it and steps back
   to the line above (an empty dialogue drops to an insert slot in the same spot instead).

So an action row degrades to "blank line → gone" in two presses, which is what a text editor trained
the author to expect. The rule is only ever what that muscle memory makes obvious, so three cases keep
the plain delete: a **multi-row selection** (a column of blank lines is nobody's intent), a **container
that holds children** (the subtree would go silently), and a **structural row** whose parent takes only
its own kind (a condition's branch, a menu's option). A childless container is a leaf and follows the
ladder like any other row.

`Delete` is the other path and is unchanged — it removes the rows outright, however many are selected.
The two keys stay two paths.

## Editing in place

A row and the same row *being edited* are one surface: no border, no sunken box, no shift in x or
height. The active/selected row highlight is the only "you are here" signal — the field carries none of
its own — so entering and leaving an edit never makes the text jump (the VS Code feel). The insert
slot is that same surface, indented to its future depth with a badge-sized spacer and its line number
swapped for a `+`, which is what lets narration's Enter fall into it without the text visibly moving.

A filled row's read-only text is a click target the full height of the row and the full width to its
right (`TextClickTarget`), with the glyphs kept vertically centred — so a click anywhere on the line,
including the strip above/below the text or the blank tail, lands the caret in the text rather than
selecting the row underneath it.

## The goal column

Arrows walk out of a row only from its true edges (`ArrowUp` on the first visual line, `ArrowDown` on
the last, `ArrowLeft`/`ArrowRight` at the very ends), so a wrapped row is walked line by line first.

Crossing rows, the caret **keeps its x**: `ArrowDown` then `ArrowUp` puts the author back where they
started, not on a line edge. Rows are separate editors — the browser's own goal column stops at the
field boundary — so the x crosses as data (`{ goalX, line }`) and the arriving row resolves it against
its own text, clamping to the nearest character when that row is shorter or starts further left (a
dialogue's text is indented past its nametag).

The column lives until the author states a new one. **Every key except a vertical arrow ends the run**
— a horizontal arrow, a click in the text, a keystroke — which is the standard editor rule and the
only one that behaves: `ArrowLeft` inside a row never reaches the row-boundary handler, so a run that
only ended on arrow-*out* would drag a stale column across the next `ArrowDown`.

## Selection

A press on a row's own text is a press *into that text* — the row is a line, and clicking a line
edits it (the VS Code rule), so the browser's selection at mouseup carries straight in:

- Click (collapsed) → enter edit, caret where the pointer landed (the blank tail lands it at line end).
- Drag / double-click within one row → enter edit, carrying the selection.
- Crossing a row boundary → abandon the text selection, switch to row-range selection, and suspend
  `user-select` for the rest of the gesture.

**Selecting a row without editing** — for delete / move / indent / multi-select — comes from the parts
that are *not* text: the line-number / grip gutter, a modified click (`Shift` / `Mod` for range /
toggle), a drag that crosses rows, or `Escape` out of an edit (which leaves the row selected). Empty
text rows are a click-to-edit surface too (the caret just clamps to 0 in the empty editor); only action
rows — which have no text — select on click and open their inspector on double-click / `Enter`.

**The whole model rests on one prerequisite: the browser must be allowed to select a row's text.**
`styles.css` resets `user-select: none` onto everything (`*, *::before, *::after`), so a row that
holds text opts back in with `.nl-selectable-text`. Without that opt-in the selection at mouseup is
always collapsed, every gesture reads as a plain click, and no row ever opens — which is exactly how
double-click-to-edit stayed broken for a whole pass while the event plumbing above it was correct and
every unit test passed. jsdom implements neither `user-select` nor native selection, so **only
driving the real app tests this.**

The suspend/restore is the fragile part: teardown must cover `mouseup`, `pointercancel` **and**
`window blur`, or text becomes permanently unselectable. Drag is safe from the row body because
dnd-kit's listeners live only on the grip. Suspending has to come from `.nl-text-select-suspended`
rather than an inline `user-select` on the rows root: the rows' own `user-select: text` is an
explicit value, and an inherited one cannot override it.

## Invalid rows (`kind: "invalid"`)

Not a note, not narration, no runtime behaviour. Payload is `{ source }` — the line as typed, so
re-editing resumes command entry from it.

Preview compiles around it (an unfinished command is normal while writing); the **build** is the gate
— `BuildService.start` scans every story in the library via `collectInvalidBlocks` and refuses. The
story compiler runs inside the game at startup, not at build time, so it cannot be that gate.

## Speakers

A dialogue row points at a real character (`characterId`) **or** a bare name (`speakerName`) — never
both. NLR's dialogue box only displays the name its `Character` carries, so a bare name is a valid
line, not an error.

That fact is what removes "nothing matched" as a state: the speaker picker always offers the typed
name back as a candidate, so the list is never empty and Tab/Enter never need a special case. Live
temp speakers are derived from the document (`collectTempSpeakers`), so one retires exactly when its
last line does.

- Candidate order: real characters → names already used in this story → the name being typed.
- Identity in the compiler keys on the name (`name:<n>`), so every line by one temp speaker shares a
  `Character`. A stale `characterId` falls back to `speakerName` rather than collapsing to "Unknown".
- The nametag is a text field, not a menu — that is how a temp speaker gets renamed, since there is no
  character record to go and edit.
- **Create character** promotes the name: creates it, rebinds every line using it
  (`promoteTempSpeaker`), reveals the Characters panel, and leaves the caret in the line being
  written.

## Known gaps

- Narration cannot begin with `/` — inside a committed narration row `/` is literal text. This is why
  narration's Enter opens the insert slot rather than another narration row: the slot is where `/`
  starts a command.
- The inspector's speaker select is real-characters-only (it speaks in `characterId`). Temp speakers
  are reachable from the nametag and the `#` slot.
