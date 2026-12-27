import { useCallback } from "react";
import type { UISurfaceId } from "@shared/types/ui-editor/document";
import { useWorkspace } from "@/apps/workspace/context";
import { focusDetachedWindow } from "@/lib/components/layout";
import { useTranslation } from "@/lib/i18n";
import { Services } from "@/lib/workspace/services/services";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { getComponentTabId } from "../modules/ui-editor/editors/componentEditorAdapter";
import {
    detachEditor,
    findEditorGroupIdForTab,
    isEditorDetached,
} from "./detachedEditors";

/**
 * Tab ids for the interface editor, as `UISurfaceEditorTab` and the surfaces panel spell them.
 *
 * The surface prefix is written in several modules already (the panel, the tab, the session file,
 * the problems scope); this one names it for the detach path so the window key and the tab id are
 * the same string. A component editor's id comes from its own module, beside the surface id it
 * edits.
 */
const SURFACE_TAB_PREFIX = "ui-editor:surface:";

export function getUiSurfaceEditorTabId(target: { surfaceId?: string; componentId?: string }): string | null {
    if (target.componentId) {
        return getComponentTabId(target.componentId);
    }
    return target.surfaceId ? `${SURFACE_TAB_PREFIX}${target.surfaceId}` : null;
}

/**
 * Whether the interface editor offers to open in a window of its own.
 *
 * Not yet: in a detached window an element can be selected but shows no frame and cannot be dragged or
 * resized, and its properties stay in the workspace. Turn this on once the canvas works there; both
 * places that offer it - the canvas toolbar and a page card's menu - read it from here.
 */
export const UI_SURFACE_EDITOR_WINDOWS_OFFERED: boolean = false;

export type UiSurfaceEditorDetachTarget = {
    /** A page or Game UI. Absent when a component definition is what is being edited. */
    surfaceId?: UISurfaceId;
    /** A component definition's editor. Takes precedence over `surfaceId`, as it does everywhere. */
    componentId?: string;
    /**
     * What the window and the tab it returns to are called.
     *
     * Callers inside the editor pass the name they already show; anyone else can leave it out and
     * the document is read for it.
     */
    title?: string;
};

/**
 * Move an interface editor out of the tab strip and into a window of its own.
 *
 * The interface editor's version of `useDetachBlueprintEditor`: one function for the pop-out
 * control in its toolbar and for any other route that wants the editor in a window, so all of them
 * agree on the tab id (the window key), the name the tab comes back under, and what happens when
 * the editor is already out there.
 *
 * The entry goes in first and the tab closes second, exactly as the blueprint editor does it: the
 * detached host mounts the window from the entry, and closing the tab is what unmounts the docked
 * editor. The window stays on the one service graph, so both views would otherwise edit the same
 * document through two editors.
 */
export function useDetachUiSurfaceEditor(): (target: UiSurfaceEditorDetachTarget) => void {
    const { t } = useTranslation();
    const { context, isInitialized } = useWorkspace();

    return useCallback(
        (target: UiSurfaceEditorDetachTarget) => {
            if (!isInitialized || !context) {
                return;
            }

            const tabId = getUiSurfaceEditorTabId(target);
            if (!tabId) {
                return;
            }

            // Already in a window: bring that window forward rather than open a second view onto
            // the same surface. Same rule as the blueprint editor, including while the first window
            // is still being created - a second request must not tear it down and build it again.
            if (isEditorDetached(tabId)) {
                focusDetachedWindow(tabId);
                return;
            }

            const documentService = context.services.get<UIDocumentService>(Services.UIDocument);
            const document = documentService.getDocument();
            const title =
                target.title ??
                (target.componentId
                    ? documentService.getComponent(target.componentId)?.name
                    : document.surfaces.find(surface => surface.id === target.surfaceId)?.name) ??
                // The tab that was closed is gone by now, so this is the one name left for a
                // surface that has just been deleted from under the editor.
                t("uiEditor.editor.interfaceNotFound");

            detachEditor({
                kind: "uiSurface",
                tabId,
                title,
                tabTitle: title,
                payload: target.componentId
                    ? { componentId: target.componentId }
                    : { surfaceId: target.surfaceId },
            });

            // A tab still open on this surface would be a second editor on it. Same reason the
            // blueprint editor closes its own tab when it pops out.
            const store = context.services.get<UIService>(Services.UI).getStore();
            const groupId = findEditorGroupIdForTab(store.getEditorLayout(), tabId);
            if (groupId) {
                store.closeEditorTabInGroup(tabId, groupId);
            }
        },
        [context, isInitialized, t],
    );
}