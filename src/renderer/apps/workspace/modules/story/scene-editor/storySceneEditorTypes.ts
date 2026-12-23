import type { AssetTransferManifestEntry } from "@shared/types/assetTransfer";
import type { Blueprint } from "@shared/types/blueprint/document";
import type { LocaleCode, LocalizationUnit } from "@shared/types/localization";
import type { StoryBlock, StoryBlockId, StoryCharacterTagSelection, StoryRichRun } from "@shared/types/story";

export type StoryBlockTarget = {
    parentId: StoryBlockId | null;
    beforeBlockId?: StoryBlockId | null;
};

/** The three stage placements `at=` accepts. */
export type StoryStagePlacement = "left" | "center" | "right";

/** What a character is showing at a given point — its "current appearance". */
export type CharacterAppearanceRef = {
    /** Preset character: the pose id. */
    pose?: string;
    /** Layered character: the tag per axis, accumulated across rows the way the engine accumulates them. */
    tags?: StoryCharacterTagSelection;
    /**
     * Whether the character was actually shown (an enter/expression), as opposed to only positioned by
     * a move on a character that was never shown. Only a shown character pictures an avatar; a
     * position-only appearance exists purely so the group-header dropdown can read/edit its placement.
     */
    shown?: boolean;
    /**
     * The character's placement (`at=`) at this point, accumulated from its most recent enter/move.
     * Drives the group-header position dropdown's current value; absent means the
     * placement was never set explicitly, so it reads as the runtime default (center).
     */
    position?: StoryStagePlacement;
    /**
     * The block id of that most-recent enter/move — the row whose `at=` the group-header dropdown
     * rewrites in place. Absent when the character has no enter/move yet (the dropdown inserts a
     * `/move` above the group head instead).
     */
    positionSourceId?: StoryBlockId;
};

export type VisibleStoryRow = {
    block: StoryBlock;
    depth: number;
    /**
     * The row's place in the whole scene, 1-based - not its place in this list.
     *
     * Folding a container or filtering to narrative rows removes lines from view without renumbering
     * the ones left, so a row's number is a property of the scene and can be named from outside it
     * (the lint report does exactly that). Sequences with gaps in them are the intended sight.
     */
    lineNumber: number;
    /**
     * For a dialogue row, the speaker's accumulated appearance at this line, so its avatar can
     * follow the most recent enter/expression. Absent on non-dialogue rows and when nothing was shown.
     */
    appearance?: CharacterAppearanceRef;
    /**
     * Dialogue-grouping role, a pure render projection. `"head"` is the first dialogue of a
     * run of same-speaker lines (renders avatar + nametag as usual); `"member"` is a continuation —
     * a later same-speaker dialogue, or a same-character expression line — which drops the badge and
     * nametag for a group rail. Absent on rows that are not part of any dialogue group.
     */
    groupRole?: "head" | "member";
    /**
     * This head's run continues on the very next row. Purely so the head can extend the group's
     * attribution rail out of its own bottom edge — the rail is what says "the lines below are still
     * this speaker", and a rail that starts one row late points at nothing.
     */
    groupContinues?: boolean;
    /**
     * The depth of the row that follows this one in the visible list, or 0 when nothing does.
     *
     * The other fact a row cannot see about itself, and the one the nesting connector needs: a branch
     * at level L ends at this row exactly when `nextRowDepth <= L`. Without it every guide ran the full
     * height of every row it passed, so a block's lines had no ends — the same thing that was wrong
     * with the dialogue rail before it learned which of its rows was last.
     */
    nextRowDepth?: number;
    /**
     * The row is compiled out (schema v7): disabled itself or nested in a disabled container.
     * Rendered muted at reduced opacity; the runtime behaves as if it were not there.
     */
    disabled?: boolean;
};

export type InsertSlot = {
    afterBlockId: StoryBlockId | null;
    focusToken: number;
    /**
     * Explicit insertion target. When set, the created block is parented here (used by the "add inside
     * a container" affordances) instead of being placed as a sibling after `afterBlockId`.
     */
    target?: StoryBlockTarget;
    /**
     * The block this slot is *rewriting* rather than inserting after — set when re-opening an invalid
     * row for editing. On commit the new block takes its place and this one is removed; on Escape
     * nothing happens and the row survives untouched, which is why the original is not deleted up
     * front. Its text seeds the slot's `value`.
     */
    replaceBlockId?: StoryBlockId;
    /**
     * The row under `replaceBlockId` is a committed command row opened as its line ("edit as text",
     * see `storyRowLineEdit`), not a draft. The commit then keeps that row's block when the line still
     * builds the same kind of row (`rewritesRowInPlace`), so it stays the row it was. `line` is what
     * the row printed: committed as it is, it changes nothing, and otherwise it is what the edit is
     * measured against (`rewriteRowFromLine`).
     */
    rewritesRow?: { line: string };
    /**
     * The slot only offers what can be done to ONE character — set when the action trigger was typed
     * into the empty dialogue row a speaker's Enter had just opened (see `startCharacterActionSlot`).
     *
     * The line being written there is still that speaker's line, so the action creator narrows to
     * their own verbs and fills their name in for the pick. Always paired with `replaceBlockId`
     * pointing at that dialogue row: the slot stands *in place of* the line the author was writing,
     * which is what lets Escape hand it back instead of leaving them a row they never finished.
     */
    characterScope?: { characterId: string; name: string };
    /**
     * A `#` typed into an empty dialogue row: the author changing who speaks this line. Like a
     * character-scoped slot it stands in place of that row (`replaceBlockId`), so Escape or
     * backspacing the `#` away gives the line back rather than leaving a row nobody finished.
     */
    speakerSwitch?: true;
};

/**
 * Where the caret lands when a row opens for editing. `"start"` / `"end"` are the plain edge
 * landings; the explicit unit range carries a selection the author already made in the read-only row
 * (drag- or double-click-select) into the editor, so the gesture that opened the row is not thrown
 * away.
 *
 * `goalX` is the vertical-arrow landing: the caret's own x carried over from the row the author left,
 * to be resolved against this row's text on the `line` they are arriving at (`"first"` coming down,
 * `"last"` coming up). Rows are separate editors, so the goal column has to cross the boundary as
 * data - the browser only maintains one within a single field.
 */
export type StoryCaretTarget =
    | "start"
    | "end"
    | { start: number; end: number }
    | { goalX: number; line: "first" | "last" };

export type EditorMode =
    | { kind: "idle" }
    | { kind: "text"; blockId: StoryBlockId; value: string; rich?: StoryRichRun[]; caret?: StoryCaretTarget }
    /**
     * The candidate menu the slot shows is derived from `value` (see `insertChooserType`), never stored -
     * a stored copy drifted, and a reopened draft row inherited a stale "none" that killed its completion.
     * `chooserDismissed` is the one thing text cannot express: Escape closing the candidates is a
     * statement about this line ("I know what I'm typing"). It is one-shot - the next keystroke clears it
     * (see `handleInsertValueChange`), so the menu comes back the moment the author edits, rather than
     * staying shut for the slot's whole life.
     *
     * `confirmation` is the just-declared line's ghost receipt (`✓ Var gold: number = 0`),
     * carried on the fresh slot that opens after a declaration commits. Like `chooserDismissed` it is
     * one-shot — the next edit strips it (see `handleInsertValueChange`) — and it lives on the slot, not
     * in separate state, so navigating to any other slot leaves it behind without anyone clearing it.
     */
    /**
     * `initialValue` seeds the slot and is **not** the live text. The line the author is typing lives in
     * the slot's own state (and, for the controller, in `insertDraftRef`), because putting it here made
     * every keystroke a state change on the editor — which re-rendered the whole row list for a
     * character typed into one field. The name says "initial" so a read that wants the live line is a
     * compile error rather than a silently stale string.
     */
    /**
     * `inputMethodLine` is set when the slot opened on what an input method typed for the trigger
     * (`・` read as `/`, see `foldInputMethodTrigger`): the line as typed, which the slot's first
     * Escape gives back. `initialValue` is then the line it was read as.
     */
    | { kind: "insert"; slot: InsertSlot; initialValue: string; chooserDismissed?: boolean; confirmation?: string; inputMethodLine?: string }
    | { kind: "inspector"; blockId: StoryBlockId };

export type SerializedStoryBlock = {
    block: StoryBlock;
    children: SerializedStoryBlock[];
};

/**
 * The project a clipboard payload was copied out of.
 *
 * `path` is the identity and the only field ever compared: it is the key `normalizeProjectPath`
 * produces, which is what every project-path comparison in Studio agrees on. `identifier` is not an
 * identity - two projects can carry the same one - and both it and `name` exist only so a paste can
 * say where the rows came from.
 */
export type StoryClipboardSource = {
    path: string;
    identifier: string;
    name: string;
};

/**
 * The files the copied rows reference, and the grant that reaches their bytes.
 *
 * Absent whenever the rows reference nothing importable, or the main process refused the offer - a
 * copy never fails over its assets. See `@shared/types/assetTransfer` for what the token stands for
 * and why an unknown one is an ordinary outcome.
 */
export type StoryClipboardAssets = {
    token: string;
    entries: AssetTransferManifestEntry[];
};

/**
 * What every language of the copying project said about the copied lines: locale code → the
 * translation unit of each line, keyed by the `textId` it had over there.
 *
 * Whole units rather than target strings, `sourceHash` included, because a translation carries more
 * than its text: a unit anchored to a source line that has since been rewritten reads as stale, and
 * a paste that re-anchored it would quietly turn a translation known to be out of date into a
 * current one. The rows arrive character for character, so what was true of the translation over
 * there is true of it here.
 *
 * Only the copied lines, and only what is actually translated - a clipboard is not a place to put a
 * project's translation library. See `storyTranslationTransfer` for how it is filled and read back.
 */
export type StoryClipboardTranslations = Record<LocaleCode, Record<string, LocalizationUnit>>;

/**
 * Story rows on the system clipboard.
 *
 * The MIME type is custom, but the clipboard is the system's: a payload written in one workspace
 * window is readable in every other one, and in another Studio instance. Everything a paste needs
 * to decide what the rows mean somewhere else therefore has to be *in here*.
 *
 * Version 1 payloads carry rows and nothing else. One is read as same-project - which is what it
 * was, on the Studio that wrote it - so a payload copied before an update still pastes the way it
 * always did.
 */
export type StoryClipboardPayload = {
    version: 1 | 2;
    kind: "narraleaf.story.actions";
    roots: SerializedStoryBlock[];
    /** Absent on version 1. See {@link StoryClipboardSource}. */
    source?: StoryClipboardSource;
    /**
     * `characterId` → display name, for every character the copied rows speak as.
     *
     * Degradation material, and nothing else: a display name is neither total nor injective over
     * characters, so it can never be used to *find* one. Two characters may share a name, and a
     * name that matched a stranger in the pasting project would bind a line to somebody the author
     * never wrote it for. Only an explicit gesture by the author turns a name back into an identity.
     */
    characterNames?: Record<string, string>;
    /** Absent when the copied rows reference no importable file. See {@link StoryClipboardAssets}. */
    assets?: StoryClipboardAssets;
    /** Absent when none of the copied lines is translated. See {@link StoryClipboardTranslations}. */
    translations?: StoryClipboardTranslations;
    /**
     * The blueprints the copied rows own, keyed by their ids in the project they were copied from:
     * what a `/blueprint` row runs, what a branch is decided by, what an inline value returns.
     * Absent when the rows own none.
     *
     * Carried whole, so a paste can give its rows copies of their own wherever it lands - in another
     * project the ids name nothing, or somebody else's graph. See `storyRowBlueprints`.
     */
    blueprints?: Record<string, Blueprint>;
};

/** Open a branch row's condition editor from the keyboard; `detail.blockId` names the branch. */
export const STORY_EDIT_BRANCH_CONDITION_EVENT = "nl-story-edit-branch-condition";
