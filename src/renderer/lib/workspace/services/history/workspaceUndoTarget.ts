import { PROPERTIES_PANEL_ID } from "@/apps/workspace/modules/properties/propertiesPanelId";
import { SEARCH_PANEL_ID } from "@/apps/workspace/modules/search/searchPanelId";
import { STORY_VARIABLES_PANEL_ID } from "@/apps/workspace/modules/story-variables/storyVariablesPanelId";
import { VARIABLE_PANEL_HISTORY_SCOPE_ID } from "../ui-editor/variablePanelHistory";
import { FocusArea, type FocusContext } from "../ui/types";
import type { HistoryScopeId } from "./historyModel";
import { blueprintHistoryScope, projectHistoryScope, searchReplaceHistoryScope } from "./historyScopes";
import type { HistoryService } from "./HistoryService";

/**
 * Whether this focus still belongs to whichever editor is open.
 *
 * The property inspector is not a place with edits of its own: everything in it writes into the
 * document the active editor is showing, which is why its edits land in that editor's undo stack.
 * Treating it as "somewhere else" meant the author changed a page's background colour in the panel,
 * pressed Ctrl+Z with the panel still focused, and the keystroke went to the project stack - which
 * has nothing in it, so nothing happened, in the one spot where the edit had just been made.
 *
 * Note this says *belongs to*, not *is*. The editor's own `mod+z` still requires real editor focus;
 * this only stops the editor's stack from being disowned while the author is working in its
 * inspector.
 */
export function isEditorOwnedFocus(focus: FocusContext, tabId?: string): boolean {
    if (focus.area === FocusArea.Editor) {
        return tabId === undefined || focus.targetId === tabId;
    }
    return focus.area === FocusArea.RightPanel && focus.targetId === PROPERTIES_PANEL_ID;
}

/**
 * Whether focus is on the Search panel, where Undo takes back the panel's last replace.
 *
 * Wherever the panel is docked. Focus inside one of its text boxes is still this, as far as the stack
 * goes: the box's own keystrokes never reach the workspace bindings, so only a menu item or a key
 * pressed on the panel itself asks.
 */
export function isSearchPanelFocus(focus: FocusContext): boolean {
    return focus.area !== FocusArea.Editor && focus.targetId === SEARCH_PANEL_ID;
}

/**
 * Which stack a plain "Undo" acts on, given where the author is.
 *
 * One function because two surfaces ask the question - the shell keybinding and the Edit menu - and
 * an Edit menu that names a different step from the one Ctrl+Z would take is worse than no menu
 * item at all.
 *
 * The rule is the boring one, and the boring one is right: **inside an editor - or in the inspector
 * that edits it - that editor's stack; anywhere else, the project's.** The tempting alternative -
 * fall back to the active editor scope when the project stack is empty - would mean pressing Ctrl+Z
 * in the assets panel rewrites a scene the author is not looking at. "Nothing to undo here" is the
 * correct answer to that keystroke.
 *
 * Two panels have a stack of their own: the Search panel, whose replaces are taken back there, across
 * every scene each one touched (`storyReplace.applyStoryReplace`), and the variables panel, whose
 * edits are kept under `VARIABLE_PANEL_HISTORY_SCOPE_ID`. Each is the panel's own undo, as an
 * editor's is, so the project's steps stay with the other panels.
 *
 * The tab strip counts as the editor under it: coming back to a tab by clicking it leaves the focus
 * there, and an interface deletes its selection from there too.
 */
export function resolveWorkspaceUndoScope(history: HistoryService, focus: FocusContext): HistoryScopeId {
    if (isEditorOwnedFocus(focus) || focus.area === FocusArea.EditorTabs) {
        return history.getActiveScopeId() ?? projectHistoryScope();
    }
    if (isSearchPanelFocus(focus)) {
        return searchReplaceHistoryScope();
    }
    if (isVariablesPanelFocus(focus)) {
        return blueprintHistoryScope(VARIABLE_PANEL_HISTORY_SCOPE_ID);
    }
    return projectHistoryScope();
}

/**
 * Whether focus is on the variables panel, whose edits ride the blueprint history channel under
 * {@link VARIABLE_PANEL_HISTORY_SCOPE_ID}. Without this the panel's Ctrl+Z went to the project stack,
 * which never holds them: a renamed or deleted variable could only be taken back from inside a
 * blueprint editor, nowhere near where the edit was made.
 */
export function isVariablesPanelFocus(focus: FocusContext): boolean {
    return focus.area !== FocusArea.Editor && focus.targetId === STORY_VARIABLES_PANEL_ID;
}
