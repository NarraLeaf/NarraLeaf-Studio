import { focusDetachedWindow } from "@/lib/components/layout";
import { isEditorDetached, releaseDetachedEditor } from "@/apps/workspace/detached/detachedEditors";
import type { EditorTabDefinition } from "../../registry/types";

/**
 * Show an interface editor tab: open it, or - when that surface is already in a window of its own -
 * navigate that window instead.
 *
 * Opening a tab as well would leave two editors on one surface: the author clicked a card, a search
 * hit or a link, and the view they were sent to would be the one that did not move. Every way into
 * an interface editor goes through here for that reason (the surfaces panel, quick open, search,
 * the welcome tab, the agent's follow mode, a linked-component card, and the canvas's own links to
 * another surface or component).
 *
 * The blueprint editor's twin is `showBlueprintEntryEditorTab`.
 */
export function showUiSurfaceEditorTab<TPayload>(
    tab: EditorTabDefinition<TPayload>,
    openEditorTab: (tab: EditorTabDefinition<TPayload>) => void,
): void {
    if (tab.payload && isEditorDetached(tab.id)) {
        if (focusDetachedWindow(tab.id)) {
            return;
        }
        // The window went away without saying so. Fall through and dock it again rather than
        // navigate into nothing.
        releaseDetachedEditor(tab.id);
    }
    openEditorTab(tab);
}