import {
    AlignCenterHorizontal,
    AlignCenterVertical,
    AlignEndHorizontal,
    AlignEndVertical,
    AlignHorizontalDistributeCenter,
    AlignStartHorizontal,
    AlignStartVertical,
    AlignVerticalDistributeCenter,
    ArrowDown,
    ArrowDownToLine,
    ArrowLeft,
    ArrowLeftToLine,
    ArrowRight,
    ArrowRightToLine,
    ArrowUp,
    ArrowUpToLine,
    ChevronDown,
    ChevronFirst,
    ChevronLast,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    ChevronsDown,
    ChevronsLeft,
    ChevronsRight,
    ChevronsUp,
    CircleQuestionMark,
    ClipboardPaste,
    Columns2,
    Command,
    Copy,
    CopyPlus,
    Diamond,
    Ear,
    Eraser,
    FastForward,
    Flag,
    FlaskConical,
    Grid3x3,
    Group,
    Hand,
    History,
    IndentDecrease,
    IndentIncrease,
    IterationCw,
    Keyboard,
    LayoutPanelTop,
    Locate,
    Maximize2,
    MonitorPlay,
    MoveDown,
    MoveUp,
    Package,
    PanelBottom,
    PanelLeft,
    PanelRight,
    PanelRightClose,
    PenLine,
    Pencil,
    Play,
    Plus,
    Redo2,
    Repeat,
    Rewind,
    Rows2,
    Scissors,
    Search,
    Settings,
    SkipBack,
    SkipForward,
    Square,
    SquareDashed,
    SquareDashedMousePointer,
    StepBack,
    StepForward,
    Trash2,
    Undo2,
    Ungroup,
    X,
    ZoomIn,
    ZoomOut,
    type LucideIcon,
} from "lucide-react";
import type { TranslationKey } from "@shared/i18n";

/**
 * The declarative keybinding catalog - the full, static list of every customizable shortcut in
 * the workspace, independent of what is currently mounted.
 *
 * Why it exists: bindings *register* lazily (an editor's shortcuts appear when its tab mounts),
 * so a registry-driven settings table only ever showed a moment's snapshot. The catalog is the
 * display and customization source of truth: the settings table and the "?" cheat sheet render
 * it in full, and user overrides key on catalog ids - stable across per-tab registration ids
 * (see `Keybinding.catalogId`).
 *
 * Defaults also resolve through here: `KeybindingService.getEffectiveKey` prefers the catalog's
 * `key` over the inline registration key, so editing a default in this file is enough.
 *
 * Adding a binding: register it as before, give it a `catalogId` (or `catalogPrefix` on
 * `useKeybindings`), and add the entry here with an i18n label. A binding without an entry still
 * works - it just only shows up in the settings table while registered ("Other" group).
 */
export interface KeybindingCatalogEntry {
    /** Stable id: what overrides persist under and what registrations reference via catalogId. */
    id: string;
    /** Default chord (`mod` = ⌘ on macOS, Ctrl elsewhere). */
    key: string;
    labelKey: TranslationKey;
    categoryKey: TranslationKey;
    /**
     * Glyph for the command palette's icon column.
     *
     * Required, not optional: a shortcut reaches the palette through this catalog and nowhere else,
     * so an omitted icon is a blank row that nothing would flag. Making it a parameter of
     * {@link entry} means the compiler asks for one when a binding is added, which is the only
     * check that runs before the gap ships.
     *
     * Repeats are intended - the column says what *kind* of thing a row is, so every undo across
     * five editors wears the same glyph, exactly as the same verb wears the same word.
     */
    icon: LucideIcon;
}

/**
 * The groups the settings table and the cheat sheet file shortcuts under - one per editor, plus the
 * workspace-wide ones. Exported because the fixed-input catalog files its mouse gestures under the
 * same groups, so an editor's keys and its gestures read as one section.
 */
export const KEYBINDING_CATEGORY = {
    general: "workspace.shell.keybindings.categories.general" as TranslationKey,
    run: "workspace.shell.keybindings.categories.run" as TranslationKey,
    view: "workspace.shell.keybindings.categories.view" as TranslationKey,
    story: "workspace.shell.keybindings.categories.story" as TranslationKey,
    uiEditor: "workspace.shell.keybindings.categories.uiEditor" as TranslationKey,
    blueprint: "workspace.shell.keybindings.categories.blueprint" as TranslationKey,
    storyMotion: "workspace.shell.keybindings.categories.storyMotion" as TranslationKey,
    assets: "workspace.shell.keybindings.categories.assets" as TranslationKey,
    localization: "workspace.shell.keybindings.categories.localization" as TranslationKey,
    voice: "workspace.shell.keybindings.categories.voice" as TranslationKey,
    lint: "workspace.shell.keybindings.categories.lint" as TranslationKey,
    search: "workspace.shell.keybindings.categories.search" as TranslationKey,
} as const;

const CATEGORY = KEYBINDING_CATEGORY;

function entry(
    id: string,
    key: string,
    labelKey: string,
    categoryKey: TranslationKey,
    icon: LucideIcon,
): KeybindingCatalogEntry {
    return { id, key, labelKey: labelKey as TranslationKey, categoryKey, icon };
}

export const KEYBINDING_CATALOG: readonly KeybindingCatalogEntry[] = [
    // --- Workspace-wide -----------------------------------------------------
    entry("workspace-command-palette", "mod+shift+p", "workspace.shell.keybindings.catalog.commandPalette", CATEGORY.general, Command),
    entry("workspace-quick-open", "mod+p", "workspace.shell.keybindings.catalog.quickOpen", CATEGORY.general, Search),
    entry("workspace-keybinding-cheatsheet", "shift+?", "workspace.shell.keybindings.catalog.cheatSheet", CATEGORY.general, Keyboard),
    // F1 is the conventional contextual-help key on Windows and Linux, and unused on macOS outside
    // the Help menu. It is `allowInEditable` where it registers: "what is this field" is a question
    // an author asks with the caret in the field.
    entry("workspace-context-help", "f1", "workspace.shell.keybindings.catalog.contextHelp", CATEGORY.general, CircleQuestionMark),
    entry("workspace-reopen-closed-tab", "mod+shift+t", "workspace.shell.keybindings.catalog.reopenClosedTab", CATEGORY.general, History),
    // General rather than View: Settings is a window of its own, not part of this one's layout.
    entry("workspace:open-settings", "mod+,", "workspace.shell.openSettings", CATEGORY.general, Settings),
    // Only fires outside an editor; inside one, that editor's own undo wins. See
    // `WorkspaceUndoKeybindings`.
    entry("workspace.undo", "mod+z", "workspace.shell.keybindings.catalog.undo", CATEGORY.general, Undo2),
    entry("workspace.redo", "mod+shift+z", "workspace.shell.keybindings.catalog.redo", CATEGORY.general, Redo2),
    entry("workspace-editor-quick-switch-next", "ctrl+tab", "workspace.shell.keybindings.catalog.quickSwitchNext", CATEGORY.general, ArrowRight),
    entry("workspace-editor-quick-switch-previous", "ctrl+shift+tab", "workspace.shell.keybindings.catalog.quickSwitchPrevious", CATEGORY.general, ArrowLeft),
    entry("editor-split-right", "mod+\\", "workspace.shell.commandPalette.editor.splitRight", CATEGORY.general, Columns2),
    entry("editor-split-down", "mod+alt+\\", "workspace.shell.commandPalette.editor.splitDown", CATEGORY.general, Rows2),
    // Registered per editor group (`editor-group-<id>-…`), hence the catalogId — without it the
    // palette showed one untranslated row per group under its catch-all section.
    //
    // ONE entry for what EditorGroup registers twice. The two registrations are the same command at
    // two scopes - the tab strip closes the multi-selection, the editor body closes the active tab -
    // and the strip's handler falls back to exactly the body's when nothing is multi-selected. Two
    // catalog rows made the settings table offer two ⌘W bindings to rebind separately and then flag
    // them as conflicting with each other, which is a conflict that cannot happen: their `when`
    // predicates are disjoint, so only ever one of them is live.
    entry("editor.close-tab", "mod+w", "workspace.shell.commandPalette.editor.closeTab", CATEGORY.general, X),

    // --- Run --------------------------------------------------------------
    // The function-key row every IDE puts a project behind: F5 starts, Shift+F5 stops. Studio has
    // two ways to start - Dev Mode and Preview - so they take F5 and F6, which is also where Godot
    // puts its two run entries, and the row carries on through the test picker and the build. All
    // of them are `allowInEditable`: an author presses F5 with the caret still in the line they
    // just wrote, and a function key types nothing that could be lost.
    //
    // Each id here is the id of the palette command it runs, so the palette shows the chord on the
    // row that already exists instead of listing the shortcut a second time (see
    // `collectPaletteCommands`). `run:stop` is the exception - one chord for whichever of the three
    // stop commands applies, which those commands point at through `keybindingId`.
    entry("run:dev-mode", "f5", "actions.run.runDevMode", CATEGORY.run, Play),
    entry("run:preview", "f6", "actions.run.runPreview", CATEGORY.run, MonitorPlay),
    entry("run:test", "f7", "test.action.open", CATEGORY.run, FlaskConical),
    entry("run:stop", "shift+f5", "workspace.shell.keybindings.catalog.run.stop", CATEGORY.run, Square),
    // The build's chord hangs off the ACTION id, because Production Build is a registered action
    // rather than a palette command (`buildAction`) and an action's shortcut is looked up - by the
    // palette and by the override map alike - under `action:<id>`.
    //
    // F10 rather than VS Code's ⇧⌘B: the sidebar wanted that chord more (see the View block), and
    // the function row reads better for it anyway - F5 runs, F6 previews, F7 tests, F10 builds, so
    // everything that acts on the whole project sits on one row.
    entry("action:narraleaf-studio:build", "f10", "actions.run.productionBuild", CATEGORY.run, Package),

    // --- View ---------------------------------------------------------------
    // The dock toggles and the two things an author reaches for without looking. `mod+j` is VS
    // Code's panel chord exactly. The left bar is `mod+shift+b` rather than VS Code's `mod+b`,
    // because Ctrl+B inside a story line is the rich-text editor's bold and taking it would mean an
    // author reaching for the sidebar silently emboldens the sentence they are on - the Shift keeps
    // the B that names a side bar while leaving bold where an author typing expects it.
    //
    // Each id is the id of the command it runs, so the palette shows the chord on the row that
    // already exists (the panel entry is `panel:<panel id>`, which is how the palette names a
    // panel-navigation command).
    entry("narraleaf-studio:toggle-left-sidebar", "mod+shift+b", "menu.window.leftSidebar", CATEGORY.view, PanelLeft),
    entry("narraleaf-studio:toggle-bottom-panel", "mod+j", "menu.window.bottomPanel", CATEGORY.view, PanelBottom),
    entry("narraleaf-studio:toggle-right-sidebar", "mod+alt+r", "menu.window.rightSidebar", CATEGORY.view, PanelRight),
    // Shows the panel and puts the caret in its query box, which is the whole gesture - `mod+f`
    // already searches the scene in front of you, so `mod+shift+f` widening that to the project is
    // the distinction VS Code draws with the same two chords.
    entry("panel:narraleaf-studio:search", "mod+shift+f", "placeholders.moduleTitles.search", CATEGORY.view, Search),

    // --- Search panel -------------------------------------------------------
    // The panel's replaces, taken back across every scene each one touched. Only with focus on the
    // panel and not in one of its boxes, where the chord stays that box's own text undo; anywhere else
    // `workspace.undo` has it. See `SearchUndoKeybindings`.
    entry("search.undo", "mod+z", "workspace.shell.keybindings.catalog.search.undo", CATEGORY.search, Undo2),
    entry("search.redo", "mod+shift+z", "workspace.shell.keybindings.catalog.search.redo", CATEGORY.search, Redo2),

    // --- Story scene editor (idle mode) ------------------------------------
    entry("story.find", "mod+f", "story.keybindings.find", CATEGORY.story, Search),
    entry("story.close-inspector", "escape", "story.keybindings.closeInspector", CATEGORY.story, PanelRightClose),
    entry("story.page-down", "pagedown", "story.keybindings.pageDown", CATEGORY.story, ChevronsDown),
    entry("story.page-up", "pageup", "story.keybindings.pageUp", CATEGORY.story, ChevronsUp),
    entry("story.edit-active", "enter", "story.keybindings.editRow", CATEGORY.story, Pencil),
    entry("story.edit-line", "f2", "story.keybindings.editRowAsText", CATEGORY.story, PenLine),
    entry("story.insert-blank-after-selection", "shift+enter", "story.keybindings.insertRow", CATEGORY.story, Plus),
    entry("story.delete", "delete", "story.keybindings.deleteRows", CATEGORY.story, Trash2),
    entry("story.backspace", "backspace", "story.keybindings.deleteRowsConfirm", CATEGORY.story, Trash2),
    entry("story.undo", "mod+z", "story.keybindings.undo", CATEGORY.story, Undo2),
    entry("story.redo", "mod+shift+z", "story.keybindings.redo", CATEGORY.story, Redo2),
    entry("story.indent", "tab", "story.keybindings.indent", CATEGORY.story, IndentIncrease),
    entry("story.outdent", "shift+tab", "story.keybindings.outdent", CATEGORY.story, IndentDecrease),
    entry("story.select-all", "mod+a", "story.keybindings.selectAll", CATEGORY.story, SquareDashedMousePointer),
    entry("story.duplicate", "mod+d", "story.keybindings.duplicateRows", CATEGORY.story, CopyPlus),
    // Moving the *selection* is a cursor move (plain arrow); moving the *row* carries content with
    // it (the heavier `Move` glyph); extending stretches one end of the selection (chevron).
    entry("story.move-selection-down", "arrowdown", "story.keybindings.moveSelectionDown", CATEGORY.story, ArrowDown),
    entry("story.move-selection-up", "arrowup", "story.keybindings.moveSelectionUp", CATEGORY.story, ArrowUp),
    entry("story.extend-selection-down", "shift+arrowdown", "story.keybindings.extendSelectionDown", CATEGORY.story, ChevronDown),
    entry("story.extend-selection-up", "shift+arrowup", "story.keybindings.extendSelectionUp", CATEGORY.story, ChevronUp),
    entry("story.move-row-down", "alt+arrowdown", "story.keybindings.moveRowDown", CATEGORY.story, MoveDown),
    entry("story.move-row-up", "alt+arrowup", "story.keybindings.moveRowUp", CATEGORY.story, MoveUp),
    entry("story.select-first", "home", "story.keybindings.selectFirst", CATEGORY.story, ArrowUpToLine),
    entry("story.select-last", "end", "story.keybindings.selectLast", CATEGORY.story, ArrowDownToLine),
    entry("story.select-first-mod", "mod+home", "story.keybindings.selectFirst", CATEGORY.story, ArrowUpToLine),
    entry("story.select-last-mod", "mod+end", "story.keybindings.selectLast", CATEGORY.story, ArrowDownToLine),
    entry("story.fold-row", "arrowleft", "story.keybindings.foldRow", CATEGORY.story, ChevronLeft),
    entry("story.unfold-row", "arrowright", "story.keybindings.unfoldRow", CATEGORY.story, ChevronRight),

    // --- UI editor ----------------------------------------------------------
    entry("ui-editor.undo", "mod+z", "workspace.shell.keybindings.catalog.uiEditor.undo", CATEGORY.uiEditor, Undo2),
    entry("ui-editor.redo", "mod+shift+z", "workspace.shell.keybindings.catalog.uiEditor.redo", CATEGORY.uiEditor, Redo2),
    entry("ui-editor.copy", "mod+c", "workspace.shell.keybindings.catalog.uiEditor.copy", CATEGORY.uiEditor, Copy),
    entry("ui-editor.cut", "mod+x", "workspace.shell.keybindings.catalog.uiEditor.cut", CATEGORY.uiEditor, Scissors),
    entry("ui-editor.paste", "mod+v", "workspace.shell.keybindings.catalog.uiEditor.paste", CATEGORY.uiEditor, ClipboardPaste),
    entry("ui-editor.dup", "mod+d", "workspace.shell.keybindings.catalog.uiEditor.duplicate", CATEGORY.uiEditor, CopyPlus),
    entry("ui-editor.group", "mod+g", "workspace.shell.keybindings.catalog.uiEditor.group", CATEGORY.uiEditor, Group),
    entry("ui-editor.ungroup", "mod+shift+g", "workspace.shell.keybindings.catalog.uiEditor.ungroup", CATEGORY.uiEditor, Ungroup),
    entry("ui-editor.selall", "mod+a", "workspace.shell.keybindings.catalog.uiEditor.selectAll", CATEGORY.uiEditor, SquareDashedMousePointer),
    entry("ui-editor.delete", "delete", "workspace.shell.keybindings.catalog.uiEditor.delete", CATEGORY.uiEditor, Trash2),
    entry("ui-editor.backspace", "backspace", "workspace.shell.keybindings.catalog.uiEditor.delete", CATEGORY.uiEditor, Trash2),
    entry("ui-editor.f2", "f2", "workspace.shell.keybindings.catalog.uiEditor.rename", CATEGORY.uiEditor, PenLine),
    entry("ui-editor.auto-layout", "shift+a", "workspace.shell.keybindings.catalog.uiEditor.autoLayout", CATEGORY.uiEditor, LayoutPanelTop),
    entry("ui-editor.escape", "escape", "workspace.shell.keybindings.catalog.uiEditor.escape", CATEGORY.uiEditor, X),
    // Alignment follows Figma's Alt row, with WASD standing in for the four edges so the two
    // centring chords keep their mnemonic letters (H and V). The glyphs are the same eight the
    // canvas toolbar uses (`SurfaceAlignMenu`), so the palette row and the button match.
    entry("ui-editor.align-left", "alt+a", "workspace.shell.keybindings.catalog.uiEditor.alignLeft", CATEGORY.uiEditor, AlignStartVertical),
    entry("ui-editor.align-horizontal-center", "alt+h", "workspace.shell.keybindings.catalog.uiEditor.alignHorizontalCenter", CATEGORY.uiEditor, AlignCenterVertical),
    entry("ui-editor.align-right", "alt+d", "workspace.shell.keybindings.catalog.uiEditor.alignRight", CATEGORY.uiEditor, AlignEndVertical),
    entry("ui-editor.align-top", "alt+w", "workspace.shell.keybindings.catalog.uiEditor.alignTop", CATEGORY.uiEditor, AlignStartHorizontal),
    entry("ui-editor.align-vertical-center", "alt+v", "workspace.shell.keybindings.catalog.uiEditor.alignVerticalCenter", CATEGORY.uiEditor, AlignCenterHorizontal),
    entry("ui-editor.align-bottom", "alt+s", "workspace.shell.keybindings.catalog.uiEditor.alignBottom", CATEGORY.uiEditor, AlignEndHorizontal),
    entry("ui-editor.distribute-horizontal", "alt+shift+h", "workspace.shell.keybindings.catalog.uiEditor.distributeHorizontal", CATEGORY.uiEditor, AlignHorizontalDistributeCenter),
    entry("ui-editor.distribute-vertical", "alt+shift+v", "workspace.shell.keybindings.catalog.uiEditor.distributeVertical", CATEGORY.uiEditor, AlignVerticalDistributeCenter),
    // Moving the selection by design pixels: one with the arrows, ten with Shift.
    entry("ui-editor.nudge-left", "arrowleft", "workspace.shell.keybindings.catalog.uiEditor.nudgeLeft", CATEGORY.uiEditor, ArrowLeft),
    entry("ui-editor.nudge-right", "arrowright", "workspace.shell.keybindings.catalog.uiEditor.nudgeRight", CATEGORY.uiEditor, ArrowRight),
    entry("ui-editor.nudge-up", "arrowup", "workspace.shell.keybindings.catalog.uiEditor.nudgeUp", CATEGORY.uiEditor, ArrowUp),
    entry("ui-editor.nudge-down", "arrowdown", "workspace.shell.keybindings.catalog.uiEditor.nudgeDown", CATEGORY.uiEditor, ArrowDown),
    entry("ui-editor.nudge-left-large", "shift+arrowleft", "workspace.shell.keybindings.catalog.uiEditor.nudgeLeftLarge", CATEGORY.uiEditor, ChevronsLeft),
    entry("ui-editor.nudge-right-large", "shift+arrowright", "workspace.shell.keybindings.catalog.uiEditor.nudgeRightLarge", CATEGORY.uiEditor, ChevronsRight),
    entry("ui-editor.nudge-up-large", "shift+arrowup", "workspace.shell.keybindings.catalog.uiEditor.nudgeUpLarge", CATEGORY.uiEditor, ChevronsUp),
    entry("ui-editor.nudge-down-large", "shift+arrowdown", "workspace.shell.keybindings.catalog.uiEditor.nudgeDownLarge", CATEGORY.uiEditor, ChevronsDown),
    // Each selected element's top-left corner onto the nearest point of the project's grid.
    entry("ui-editor.snap-to-grid", "r", "workspace.shell.keybindings.catalog.uiEditor.snapToGrid", CATEGORY.uiEditor, Grid3x3),
    // Layer order, as in Figma: Cmd/Ctrl+] and [ one step, with Alt all the way.
    entry("ui-editor.bring-forward", "mod+]", "workspace.shell.keybindings.catalog.uiEditor.bringForward", CATEGORY.uiEditor, MoveUp),
    entry("ui-editor.send-backward", "mod+[", "workspace.shell.keybindings.catalog.uiEditor.sendBackward", CATEGORY.uiEditor, MoveDown),
    entry("ui-editor.bring-to-front", "mod+alt+]", "workspace.shell.keybindings.catalog.uiEditor.bringToFront", CATEGORY.uiEditor, ArrowUpToLine),
    entry("ui-editor.send-to-back", "mod+alt+[", "workspace.shell.keybindings.catalog.uiEditor.sendToBack", CATEGORY.uiEditor, ArrowDownToLine),
    // The view: bare keys, as in a design tool (Cmd+= and Cmd+- belong to the Studio's own zoom).
    entry("ui-editor.zoom-in", "=", "workspace.shell.keybindings.catalog.uiEditor.zoomIn", CATEGORY.uiEditor, ZoomIn),
    entry("ui-editor.zoom-out", "-", "workspace.shell.keybindings.catalog.uiEditor.zoomOut", CATEGORY.uiEditor, ZoomOut),
    entry("ui-editor.zoom-actual", "shift+0", "workspace.shell.keybindings.catalog.uiEditor.zoomActual", CATEGORY.uiEditor, Square),
    entry("ui-editor.zoom-fit", "shift+1", "workspace.shell.keybindings.catalog.uiEditor.zoomFit", CATEGORY.uiEditor, Maximize2),
    entry("ui-editor.zoom-selection", "shift+2", "workspace.shell.keybindings.catalog.uiEditor.zoomSelection", CATEGORY.uiEditor, Locate),
    // Tools.
    entry("ui-editor.tool-select", "v", "workspace.shell.keybindings.catalog.uiEditor.toolSelect", CATEGORY.uiEditor, SquareDashedMousePointer),
    entry("ui-editor.tool-hand", "h", "workspace.shell.keybindings.catalog.uiEditor.toolHand", CATEGORY.uiEditor, Hand),
    // Walking the layer tree from the keyboard.
    entry("ui-editor.select-children", "enter", "workspace.shell.keybindings.catalog.uiEditor.selectChildren", CATEGORY.uiEditor, IndentIncrease),
    entry("ui-editor.select-parent", "shift+enter", "workspace.shell.keybindings.catalog.uiEditor.selectParent", CATEGORY.uiEditor, IndentDecrease),
    entry("ui-editor.select-next-sibling", "tab", "workspace.shell.keybindings.catalog.uiEditor.selectNextSibling", CATEGORY.uiEditor, ChevronDown),
    entry("ui-editor.select-previous-sibling", "shift+tab", "workspace.shell.keybindings.catalog.uiEditor.selectPreviousSibling", CATEGORY.uiEditor, ChevronUp),

    // --- Blueprint editor ----------------------------------------------------
    entry("blueprint.undo", "mod+z", "workspace.shell.keybindings.catalog.blueprint.undo", CATEGORY.blueprint, Undo2),
    entry("blueprint.redo", "mod+shift+z", "workspace.shell.keybindings.catalog.blueprint.redo", CATEGORY.blueprint, Redo2),
    entry("blueprint.copy", "mod+c", "workspace.shell.keybindings.catalog.blueprint.copy", CATEGORY.blueprint, Copy),
    entry("blueprint.cut", "mod+x", "workspace.shell.keybindings.catalog.blueprint.cut", CATEGORY.blueprint, Scissors),
    entry("blueprint.paste", "mod+v", "workspace.shell.keybindings.catalog.blueprint.paste", CATEGORY.blueprint, ClipboardPaste),
    // The selection in the blueprint text format, for a paste elsewhere or a question to a chat tool.
    entry("blueprint.copy-as-text", "mod+shift+c", "workspace.shell.keybindings.catalog.blueprint.copyAsText", CATEGORY.blueprint, Copy),
    // The UI editor's everyday keys, which the blueprint canvas lacked.
    entry("blueprint.duplicate", "mod+d", "workspace.shell.keybindings.catalog.blueprint.duplicate", CATEGORY.blueprint, CopyPlus),
    entry("blueprint.select-all", "mod+a", "workspace.shell.keybindings.catalog.blueprint.selectAll", CATEGORY.blueprint, Copy),
    entry("blueprint.deselect", "escape", "workspace.shell.keybindings.catalog.blueprint.deselect", CATEGORY.blueprint, Copy),

    // --- Story motion editor -------------------------------------------------
    entry("story-motion.undo", "mod+z", "workspace.shell.keybindings.catalog.storyMotion.undo", CATEGORY.storyMotion, Undo2),
    entry("story-motion.redo", "mod+shift+z", "workspace.shell.keybindings.catalog.storyMotion.redo", CATEGORY.storyMotion, Redo2),
    entry("story-motion.delete", "delete", "workspace.shell.keybindings.catalog.storyMotion.delete", CATEGORY.storyMotion, Trash2),
    entry("story-motion.backspace", "backspace", "workspace.shell.keybindings.catalog.storyMotion.delete", CATEGORY.storyMotion, Trash2),
    // These six registered without catalog entries, so they were unrebindable and invisible in the
    // settings table and cheat sheet - found by `keybindingCatalog.test.ts`, not by hand.
    entry("story-motion.prev-frame", "arrowleft", "workspace.shell.keybindings.catalog.storyMotion.prevFrame", CATEGORY.storyMotion, ChevronLeft),
    entry("story-motion.next-frame", "arrowright", "workspace.shell.keybindings.catalog.storyMotion.nextFrame", CATEGORY.storyMotion, ChevronRight),
    entry("story-motion.prev-frames", "shift+arrowleft", "workspace.shell.keybindings.catalog.storyMotion.prevFrames", CATEGORY.storyMotion, ChevronsLeft),
    entry("story-motion.next-frames", "shift+arrowright", "workspace.shell.keybindings.catalog.storyMotion.nextFrames", CATEGORY.storyMotion, ChevronsRight),
    entry("story-motion.playhead-start", "home", "workspace.shell.keybindings.catalog.storyMotion.playheadStart", CATEGORY.storyMotion, SkipBack),
    entry("story-motion.playhead-end", "end", "workspace.shell.keybindings.catalog.storyMotion.playheadEnd", CATEGORY.storyMotion, SkipForward),
    // Transport after Premiere: Space plays, J/K/L shuttle (a second J or L doubles the speed), R
    // loops as in the audio and video previews. Up and Down go to the previous and next keyframe,
    // the way they go to the previous and next edit in a sequence.
    entry("story-motion.play-pause", "space", "workspace.shell.keybindings.catalog.storyMotion.playPause", CATEGORY.storyMotion, Play),
    entry("story-motion.play-reverse", "j", "workspace.shell.keybindings.catalog.storyMotion.playReverse", CATEGORY.storyMotion, Rewind),
    entry("story-motion.stop", "k", "workspace.shell.keybindings.catalog.storyMotion.stop", CATEGORY.storyMotion, Square),
    entry("story-motion.play-forward", "l", "workspace.shell.keybindings.catalog.storyMotion.playForward", CATEGORY.storyMotion, FastForward),
    entry("story-motion.loop", "r", "workspace.shell.keybindings.catalog.storyMotion.loop", CATEGORY.storyMotion, Repeat),
    entry("story-motion.prev-keyframe", "arrowup", "workspace.shell.keybindings.catalog.storyMotion.prevKeyframe", CATEGORY.storyMotion, StepBack),
    entry("story-motion.next-keyframe", "arrowdown", "workspace.shell.keybindings.catalog.storyMotion.nextKeyframe", CATEGORY.storyMotion, StepForward),
    // Editing keyframes: I inserts at the playhead (Blender's key), Alt+arrows nudge by a frame
    // and Alt+Shift by ten (After Effects), and the clipboard pastes at the playhead.
    entry("story-motion.insert-keyframe", "i", "workspace.shell.keybindings.catalog.storyMotion.insertKeyframe", CATEGORY.storyMotion, Diamond),
    entry("story-motion.select-all", "mod+a", "workspace.shell.keybindings.catalog.storyMotion.selectAll", CATEGORY.storyMotion, SquareDashedMousePointer),
    entry("story-motion.clear-selection", "escape", "workspace.shell.keybindings.catalog.storyMotion.clearSelection", CATEGORY.storyMotion, SquareDashed),
    entry("story-motion.copy", "mod+c", "workspace.shell.keybindings.catalog.storyMotion.copy", CATEGORY.storyMotion, Copy),
    entry("story-motion.cut", "mod+x", "workspace.shell.keybindings.catalog.storyMotion.cut", CATEGORY.storyMotion, Scissors),
    entry("story-motion.paste", "mod+v", "workspace.shell.keybindings.catalog.storyMotion.paste", CATEGORY.storyMotion, ClipboardPaste),
    entry("story-motion.nudge-left", "alt+arrowleft", "workspace.shell.keybindings.catalog.storyMotion.nudgeLeft", CATEGORY.storyMotion, ArrowLeft),
    entry("story-motion.nudge-right", "alt+arrowright", "workspace.shell.keybindings.catalog.storyMotion.nudgeRight", CATEGORY.storyMotion, ArrowRight),
    entry("story-motion.nudge-left-large", "alt+shift+arrowleft", "workspace.shell.keybindings.catalog.storyMotion.nudgeLeftLarge", CATEGORY.storyMotion, ChevronsLeft),
    entry("story-motion.nudge-right-large", "alt+shift+arrowright", "workspace.shell.keybindings.catalog.storyMotion.nudgeRightLarge", CATEGORY.storyMotion, ChevronsRight),
    // The timeline's zoom keys are the audio and video previews' keys.
    entry("story-motion.zoom-in", "=", "workspace.shell.keybindings.catalog.storyMotion.zoomIn", CATEGORY.storyMotion, ZoomIn),
    entry("story-motion.zoom-out", "-", "workspace.shell.keybindings.catalog.storyMotion.zoomOut", CATEGORY.storyMotion, ZoomOut),
    entry("story-motion.zoom-fit", "0", "workspace.shell.keybindings.catalog.storyMotion.zoomFit", CATEGORY.storyMotion, Maximize2),
    // The motion library in the bottom tray: the asset panel's rename key, the interface editor's
    // duplicate key, and Delete.
    entry("story-motion.library.rename", "f2", "workspace.shell.keybindings.catalog.storyMotion.libraryRename", CATEGORY.storyMotion, PenLine),
    entry("story-motion.library.duplicate", "mod+d", "workspace.shell.keybindings.catalog.storyMotion.libraryDuplicate", CATEGORY.storyMotion, Copy),
    entry("story-motion.library.delete", "delete", "workspace.shell.keybindings.catalog.storyMotion.libraryDelete", CATEGORY.storyMotion, Trash2),

    // --- Assets panel --------------------------------------------------------
    entry("assets.copy", "mod+c", "assets.shortcuts.copy", CATEGORY.assets, Copy),
    entry("assets.cut", "mod+x", "assets.shortcuts.cut", CATEGORY.assets, Scissors),
    entry("assets.paste", "mod+v", "assets.shortcuts.paste", CATEGORY.assets, ClipboardPaste),
    entry("assets.delete", "delete", "assets.shortcuts.delete", CATEGORY.assets, Trash2),
    // The Mac delete key sends Backspace. Bound only to Delete, the panel ignored it there while the
    // story and UI editors beside it took both.
    entry("assets.delete-backspace", "backspace", "assets.shortcuts.deleteBackspace", CATEGORY.assets, Trash2),
    entry("assets.rename", "f2", "assets.shortcuts.rename", CATEGORY.assets, PenLine),

    // --- Audio preview -------------------------------------------------------
    entry("assets.audio.play-pause", "space", "assets.audio.keybindings.playPause", CATEGORY.assets, Play),
    entry("assets.audio.to-start", "home", "assets.audio.keybindings.toStart", CATEGORY.assets, SkipBack),
    entry("assets.audio.to-end", "end", "assets.audio.keybindings.toEnd", CATEGORY.assets, SkipForward),
    entry("assets.audio.nudge-back", "arrowleft", "assets.audio.keybindings.nudgeBack", CATEGORY.assets, ChevronLeft),
    entry("assets.audio.nudge-forward", "arrowright", "assets.audio.keybindings.nudgeForward", CATEGORY.assets, ChevronRight),
    entry("assets.audio.nudge-back-coarse", "shift+arrowleft", "assets.audio.keybindings.nudgeBackCoarse", CATEGORY.assets, ChevronsLeft),
    entry("assets.audio.nudge-forward-coarse", "shift+arrowright", "assets.audio.keybindings.nudgeForwardCoarse", CATEGORY.assets, ChevronsRight),
    // The transport's repeat toggle sits on `r` so the three markers can own I, L and O - one
    // letter each, bare to set, shift to jump, mod+shift to clear. The glyphs follow that same
    // three-verb shape: set / jump to / clear, so a marker row is read by its verb first.
    entry("assets.audio.loop", "r", "assets.audio.keybindings.loop", CATEGORY.assets, Repeat),
    entry("assets.audio.mark-in", "i", "assets.audio.keybindings.markIn", CATEGORY.assets, ArrowRightToLine),
    entry("assets.audio.mark-loop", "l", "assets.audio.keybindings.markLoop", CATEGORY.assets, Flag),
    entry("assets.audio.mark-out", "o", "assets.audio.keybindings.markOut", CATEGORY.assets, ArrowLeftToLine),
    entry("assets.audio.go-to-in", "shift+i", "assets.audio.keybindings.goToIn", CATEGORY.assets, ChevronFirst),
    entry("assets.audio.go-to-loop", "shift+l", "assets.audio.keybindings.goToLoop", CATEGORY.assets, Locate),
    entry("assets.audio.go-to-out", "shift+o", "assets.audio.keybindings.goToOut", CATEGORY.assets, ChevronLast),
    entry("assets.audio.clear-in", "mod+shift+i", "assets.audio.keybindings.clearIn", CATEGORY.assets, Eraser),
    entry("assets.audio.clear-loop", "mod+shift+l", "assets.audio.keybindings.clearLoop", CATEGORY.assets, Eraser),
    entry("assets.audio.clear-out", "mod+shift+o", "assets.audio.keybindings.clearOut", CATEGORY.assets, Eraser),
    entry("assets.audio.clear-markers", "mod+shift+backspace", "assets.audio.keybindings.clearMarkers", CATEGORY.assets, Eraser),
    // The seam audition sits beside play: shift+space plays the few seconds across the loop's
    // turnaround instead of the whole region.
    entry("assets.audio.audition-seam", "shift+space", "assets.audio.keybindings.auditionSeam", CATEGORY.assets, Ear),
    entry("assets.audio.undo", "mod+z", "assets.audio.keybindings.undo", CATEGORY.assets, Undo2),
    entry("assets.audio.redo", "mod+shift+z", "assets.audio.keybindings.redo", CATEGORY.assets, Redo2),
    entry("assets.audio.select-all", "mod+a", "assets.audio.keybindings.selectAll", CATEGORY.assets, SquareDashedMousePointer),
    entry("assets.audio.clear-selection", "escape", "assets.audio.keybindings.clearSelection", CATEGORY.assets, SquareDashed),
    entry("assets.audio.zoom-in", "=", "assets.audio.keybindings.zoomIn", CATEGORY.assets, ZoomIn),
    entry("assets.audio.zoom-out", "-", "assets.audio.keybindings.zoomOut", CATEGORY.assets, ZoomOut),
    entry("assets.audio.zoom-fit", "0", "assets.audio.keybindings.zoomFit", CATEGORY.assets, Maximize2),

    // --- Video preview -------------------------------------------------------
    // The audio preview's keys wherever the two do the same thing, so moving between the two tabs
    // costs nothing. The arrows step whole frames here rather than a tenth of a second: a frame is
    // the unit a picture is inspected in.
    entry("assets.video.play-pause", "space", "assets.video.keybindings.playPause", CATEGORY.assets, Play),
    entry("assets.video.audition-seam", "shift+space", "assets.video.keybindings.auditionSeam", CATEGORY.assets, IterationCw),
    entry("assets.video.to-start", "home", "assets.video.keybindings.toStart", CATEGORY.assets, SkipBack),
    entry("assets.video.to-end", "end", "assets.video.keybindings.toEnd", CATEGORY.assets, SkipForward),
    entry("assets.video.previous-frame", "arrowleft", "assets.video.keybindings.previousFrame", CATEGORY.assets, StepBack),
    entry("assets.video.next-frame", "arrowright", "assets.video.keybindings.nextFrame", CATEGORY.assets, StepForward),
    entry("assets.video.back-second", "shift+arrowleft", "assets.video.keybindings.backSecond", CATEGORY.assets, ChevronsLeft),
    entry("assets.video.forward-second", "shift+arrowright", "assets.video.keybindings.forwardSecond", CATEGORY.assets, ChevronsRight),
    entry("assets.video.loop", "r", "assets.video.keybindings.loop", CATEGORY.assets, Repeat),
    entry("assets.video.select-all", "mod+a", "assets.video.keybindings.selectAll", CATEGORY.assets, SquareDashedMousePointer),
    entry("assets.video.clear-selection", "escape", "assets.video.keybindings.clearSelection", CATEGORY.assets, SquareDashed),
    entry("assets.video.zoom-in", "=", "assets.video.keybindings.zoomIn", CATEGORY.assets, ZoomIn),
    entry("assets.video.zoom-out", "-", "assets.video.keybindings.zoomOut", CATEGORY.assets, ZoomOut),
    entry("assets.video.zoom-fit", "0", "assets.video.keybindings.zoomFit", CATEGORY.assets, Maximize2),

    // --- Image preview -------------------------------------------------------
    // The chords the preview has always answered, which are the ones image viewers share. Reset fits
    // the picture to the tab, so it wears the fit glyph.
    entry("assets.image.zoom-in", "mod+=", "assets.image.keybindings.zoomIn", CATEGORY.assets, ZoomIn),
    entry("assets.image.zoom-out", "mod+-", "assets.image.keybindings.zoomOut", CATEGORY.assets, ZoomOut),
    entry("assets.image.reset-view", "mod+0", "assets.image.keybindings.resetView", CATEGORY.assets, Maximize2),

    // --- Translation and voice tables ---------------------------------------
    // Two tables, one command, one chord. They are separate entries rather than one shared id
    // because the chord is scoped to whichever table holds editor focus, and an author rebinding
    // "find in the voice table" should not be told they have also rebound the translation one.
    entry("localization.find", "mod+f", "workspace.shell.keybindings.catalog.localizationFind", CATEGORY.localization, Search),
    entry("voice.find", "mod+f", "workspace.shell.keybindings.catalog.voiceFind", CATEGORY.voice, Search),
    entry("lint.find", "mod+f", "workspace.shell.keybindings.catalog.lintFind", CATEGORY.lint, Search),
    entry("blueprint.overview.find", "mod+f", "workspace.shell.keybindings.catalog.blueprintOverviewFind", CATEGORY.blueprint, Search),
];

/**
 * The parts of a group that listen on their own, by the id prefix their bindings share. Each is an
 * editor or a panel whose keys are live only while focus is in it, filed under the group of the thing
 * it belongs to: Assets holds the panel and three previews.
 */
const OWN_SURFACE_PREFIXES = [
    "assets.audio.",
    "assets.video.",
    "assets.image.",
    "blueprint.overview.",
    "story-motion.library.",
] as const;

/**
 * Where a binding's key is heard. Two bindings of one surface are live together, so one chord cannot
 * serve both; two of different surfaces can share it. The group (`categoryKey`) says only where a row
 * is listed, and a group can hold several surfaces.
 */
export function keybindingSurface(item: KeybindingCatalogEntry): string {
    return OWN_SURFACE_PREFIXES.find(prefix => item.id.startsWith(prefix)) ?? item.categoryKey;
}

const CATALOG_BY_ID = new Map(KEYBINDING_CATALOG.map(item => [item.id, item]));

export function getKeybindingCatalogEntry(id: string): KeybindingCatalogEntry | undefined {
    return CATALOG_BY_ID.get(id);
}

/**
 * The chord an author would actually press for a command, as every surface that shows one must read
 * it: an override first, then the catalog's default, then whatever the registration carried inline.
 *
 * `bindingId` is the catalog id. An action's is `action:<action id>` - the id `UIStore` would file a
 * `shortcut` under - which is what lets an action carry a rebindable default without declaring one
 * (see `workspace-run-shortcuts`: a declared `shortcut` registers a second binding no catalog entry
 * governs, so it can be neither rebound nor found in the settings table).
 *
 * Resolution only. Nothing here registers a key; the surfaces that call it are drawing a label.
 */
export function resolveShortcut(
    bindingId: string,
    overrides: Readonly<Record<string, string>>,
    inline?: string,
): string | undefined {
    return overrides[bindingId] ?? getKeybindingCatalogEntry(bindingId)?.key ?? inline;
}

/** {@link resolveShortcut} for a registered action, which files its chord under `action:<id>`. */
export function resolveActionShortcut(
    actionId: string,
    overrides: Readonly<Record<string, string>>,
    inline?: string,
): string | undefined {
    return resolveShortcut(`action:${actionId}`, overrides, inline);
}
