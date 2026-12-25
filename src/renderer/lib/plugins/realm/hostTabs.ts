/**
 * The workspace's editor tabs as a plugin's host sees them: by what each one draws.
 *
 * `app.services.ui.editors` addresses one group of tabs - the first, unless it is told another -
 * and a tab does not stay where it was opened: the author drags it into a split. What a plugin
 * drew in has to be found again when the plugin goes, in whichever pane it ended up.
 *
 * And it has to be found by something other than its id. An id outlives the tab it named: the
 * author closes the plugin's tab, or another tab is opened in its place, and what stands under
 * that id afterwards is Studio's own or another plugin's, with the author's work in it. What a
 * tab draws does not change hands that way - the component in it is the one its opener put
 * there - so that is what a tab is known by here.
 */

import type { EditorLayout } from "@/apps/workspace/registry/types";

export type PluginRealmHostTabs = {
    /** What each tab open under this id draws: one component for every group that holds such a tab. */
    drawnUnder(tabId: string): unknown[];
    /**
     * Close every tab that draws one of these components, in whichever group it is: the ones under
     * one id, or with no id given, all of them.
     */
    close(draws: (component: unknown) => boolean, tabId?: string): void;
};

/** The part of the workspace's store this reads and writes. */
export type WorkspaceTabStore = {
    getEditorLayout(): Readonly<EditorLayout>;
    closeEditorTabInGroup(tabId: string, groupId?: string): unknown;
};

type TabPlace = { groupId: string; tabId: string; component: unknown };

function tabPlaces(layout: Readonly<EditorLayout>, into: TabPlace[] = []): TabPlace[] {
    if ("tabs" in layout) {
        for (const tab of layout.tabs) {
            into.push({ groupId: layout.id, tabId: tab.id, component: tab.component });
        }
        return into;
    }
    tabPlaces(layout.first, into);
    tabPlaces(layout.second, into);
    return into;
}

export function workspaceTabs(store: WorkspaceTabStore): PluginRealmHostTabs {
    const matching = (draws: (component: unknown) => boolean, tabId?: string): TabPlace[] =>
        tabPlaces(store.getEditorLayout()).filter(place => (tabId === undefined || place.tabId === tabId) && draws(place.component));
    return {
        drawnUnder: tabId => matching(() => true, tabId).map(place => place.component),
        close: (draws, tabId) => {
            // One at a time, looking again after each: closing the last tab of a group takes the
            // group away with it, and a group named from an earlier look may no longer be there.
            for (let left = matching(draws, tabId); left.length > 0;) {
                store.closeEditorTabInGroup(left[0].tabId, left[0].groupId);
                const after = matching(draws, tabId);
                if (after.length >= left.length) {
                    // Nothing closed: a tab the store will not let go of is not asked for forever.
                    return;
                }
                left = after;
            }
        },
    };
}
