import { describe, expect, it } from "vitest";
import { PROPERTIES_PANEL_ID } from "@/apps/workspace/modules/properties/propertiesPanelId";
import { SEARCH_PANEL_ID } from "@/apps/workspace/modules/search/searchPanelId";
import { FocusArea } from "../ui/types";
import type { HistoryService } from "./HistoryService";
import { blueprintHistoryScope, projectHistoryScope, searchReplaceHistoryScope } from "./historyScopes";
import { isEditorOwnedFocus, isSearchPanelFocus, resolveWorkspaceUndoScope } from "./workspaceUndoTarget";
import { STORY_VARIABLES_PANEL_ID } from "@/apps/workspace/modules/story-variables/storyVariablesPanelId";
import { VARIABLE_PANEL_HISTORY_SCOPE_ID } from "../ui-editor/variablePanelHistory";

function historyWithActiveScope(scopeId: string | null): HistoryService {
    return { getActiveScopeId: () => scopeId } as unknown as HistoryService;
}

describe("resolveWorkspaceUndoScope", () => {
    it("takes the focused editor's scope when the author is in an editor", () => {
        const history = historyWithActiveScope("story-scene:s:1");
        expect(resolveWorkspaceUndoScope(history, { area: FocusArea.Editor, targetId: "tab" }))
            .toBe("story-scene:s:1");
    });

    it("takes the scope of the editor in front while the focus is on its tab", () => {
        const strip = { area: FocusArea.EditorTabs, targetId: "main" };
        expect(resolveWorkspaceUndoScope(historyWithActiveScope("ui-surface:page-1"), strip)).toBe("ui-surface:page-1");
        expect(resolveWorkspaceUndoScope(historyWithActiveScope(null), strip)).toBe(projectHistoryScope());
    });

    it("falls back to the project scope for an editor that has no history of its own", () => {
        const history = historyWithActiveScope(null);
        expect(resolveWorkspaceUndoScope(history, { area: FocusArea.Editor, targetId: "tab" }))
            .toBe(projectHistoryScope());
    });

    it.each([FocusArea.LeftPanel, FocusArea.RightPanel, FocusArea.BottomPanel, FocusArea.None])(
        "uses the project scope outside an editor (%s)",
        area => {
            // Deliberately NOT the active editor scope: undo pressed in the character panel must
            // not rewrite a scene the author cannot see, even though one is open behind it.
            const history = historyWithActiveScope("story-scene:s:1");
            expect(resolveWorkspaceUndoScope(history, { area })).toBe(projectHistoryScope());
        },
    );

    it.each([FocusArea.LeftPanel, FocusArea.RightPanel, FocusArea.BottomPanel])(
        "takes the variables panel's own stack while it has focus (%s)",
        area => {
            // Its edits ride the blueprint channel under a fixed id; the project stack never holds
            // them, so Ctrl+Z there used to do nothing.
            const history = historyWithActiveScope("story-scene:s:1");
            expect(resolveWorkspaceUndoScope(history, { area, targetId: STORY_VARIABLES_PANEL_ID }))
                .toBe(blueprintHistoryScope(VARIABLE_PANEL_HISTORY_SCOPE_ID));
        },
    );

    it("keeps the editor's scope while the author is in its property inspector", () => {
        // The inspector's edits go into this very stack, so Ctrl+Z pressed there has to reach it.
        // Routing to the project scope meant the author changed a page's background and then found
        // undo did nothing, without leaving the panel they had changed it in.
        const history = historyWithActiveScope("ui-surface:page-1");
        expect(resolveWorkspaceUndoScope(history, {
            area: FocusArea.RightPanel,
            targetId: PROPERTIES_PANEL_ID,
        })).toBe("ui-surface:page-1");
    });

    it("takes the Search panel's own stack there, wherever the panel is docked", () => {
        // Its replaces are undone where they were made, across every scene each one touched; the
        // project's steps stay with the other panels.
        const history = historyWithActiveScope("story-scene:s:1");
        for (const area of [FocusArea.LeftPanel, FocusArea.RightPanel]) {
            expect(resolveWorkspaceUndoScope(history, { area, targetId: SEARCH_PANEL_ID }))
                .toBe(searchReplaceHistoryScope());
        }
        expect(isSearchPanelFocus({ area: FocusArea.Editor, targetId: SEARCH_PANEL_ID })).toBe(false);
    });

    it("still leaves other right-side panels on the project scope", () => {
        const history = historyWithActiveScope("ui-surface:page-1");
        expect(resolveWorkspaceUndoScope(history, {
            area: FocusArea.RightPanel,
            targetId: "narraleaf-studio:some-other-panel",
        })).toBe(projectHistoryScope());
    });
});

describe("isEditorOwnedFocus", () => {
    it("matches one named tab, so a split view does not answer for its neighbour", () => {
        expect(isEditorOwnedFocus({ area: FocusArea.Editor, targetId: "tab-a" }, "tab-a")).toBe(true);
        expect(isEditorOwnedFocus({ area: FocusArea.Editor, targetId: "tab-b" }, "tab-a")).toBe(false);
    });

    it("treats the inspector as owned by whichever editor is asking", () => {
        // No tab id can be checked here - the panel belongs to the active editor, not to a tab -
        // so this is what keeps an editor from disowning its stack when focus moves to the panel.
        const inspector = { area: FocusArea.RightPanel, targetId: PROPERTIES_PANEL_ID };
        expect(isEditorOwnedFocus(inspector, "tab-a")).toBe(true);
        expect(isEditorOwnedFocus(inspector)).toBe(true);
    });

    it("does not claim panels that edit something else", () => {
        expect(isEditorOwnedFocus({ area: FocusArea.LeftPanel, targetId: "narraleaf-studio:assets" })).toBe(false);
        expect(isEditorOwnedFocus({ area: FocusArea.None })).toBe(false);
    });
});
