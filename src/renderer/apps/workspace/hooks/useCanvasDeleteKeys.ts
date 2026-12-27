import { FocusArea } from "@/lib/workspace/services/ui/types";
import { useIsFocused } from "./useFocus";

const CANVAS_DELETE_KEYS: string[] = ["Backspace", "Delete"];

/**
 * React Flow's `deleteKeyCode` for a canvas in an editor tab: the delete keys while that tab is the
 * one being worked in, and none otherwise.
 *
 * React Flow listens on the whole document, and a tab in the background stays mounted with its
 * selection. Left on, Delete in another editor or in a side panel also deleted whatever was selected
 * in a graph nobody was looking at.
 */
export function useCanvasDeleteKeys(tabId: string): string[] | null {
    return useIsFocused(FocusArea.Editor, tabId) ? CANVAS_DELETE_KEYS : null;
}
