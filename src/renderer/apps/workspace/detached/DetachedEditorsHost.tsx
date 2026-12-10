import { useCallback, useRef, useSyncExternalStore } from "react";
import { PanelsTopLeft } from "lucide-react";
import { DetachedWindow } from "@/lib/components/layout";
import { useGlobalSetting } from "@/lib/settings/useGlobalSetting";
import {
    DETACHED_EDITOR_ON_CLOSE_KEY,
    resolveDetachedEditorOnClose,
    type DetachedEditorOnClose,
} from "@/lib/settings/detachedEditorCloseOptions";
import { useTranslation } from "@/lib/i18n";
import { useRegistry } from "../registry";
import { BlueprintEntryTab } from "../modules/blueprint-lite/editors/BlueprintEntryTab";
import { UISurfaceEditorTab } from "../modules/ui-editor/editors/UISurfaceEditorTab";
import { useOpenBlueprintTarget } from "../modules/blueprint-lite/hooks/useOpenBlueprintTarget";
import { blueprintTargetKeepingLayer } from "../modules/blueprint-lite/blueprintEntryTabId";
import {
    readDetachedEditors,
    releaseDetachedEditor,
    subscribeDetachedEditors,
    type DetachedEditor,
} from "./detachedEditors";

/**
 * Every editor currently living in a window of its own.
 *
 * Mounted once, high in the workspace tree and outside the editor area, because that is what lets
 * a detached editor outlive the tab it came from: popping out closes the tab, which unmounts
 * everything under it, and an editor whose window contents unmount is an empty window. From here
 * the editor is portalled into its own window (see `DetachedWindow`) while staying inside every
 * provider the workspace has - the same services, the same document, the same undo stack.
 */
export function DetachedEditorsHost() {
    const entries = useSyncExternalStore(subscribeDetachedEditors, readDetachedEditors);
    const onCloseBehavior = useDetachedEditorOnClose();
    const openBlueprint = useOpenBlueprintTarget();
    const { openEditorTab } = useRegistry();
    const { t } = useTranslation();

    // Read at close time, not at render time: the author can change the setting in the separate
    // Settings window while the detached editor is open, and the answer that matters is the one in
    // force when the window actually closes.
    const behaviorRef = useRef<DetachedEditorOnClose>(onCloseBehavior);
    behaviorRef.current = onCloseBehavior;

    const onWindowClosed = useCallback(
        (entry: DetachedEditor) => {
            if (!releaseDetachedEditor(entry.tabId)) {
                return;
            }
            if (behaviorRef.current !== "restoreTab") {
                return;
            }
            if (entry.kind === "blueprint") {
                // Back on the layer the window had open, which the window kept in its payload.
                openBlueprint(blueprintTargetKeepingLayer(entry.payload, entry.tabTitle));
                return;
            }
            // Back as the tab it was, under the name it had. The tab id is the window key, so the
            // restored editor is the same surface the window was showing.
            openEditorTab({
                id: entry.tabId,
                title: entry.tabTitle,
                icon: <PanelsTopLeft className="w-4 h-4" />,
                component: UISurfaceEditorTab,
                payload: entry.payload,
                closable: true,
                modified: false,
            });
        },
        [openBlueprint, openEditorTab, t],
    );

    return (
        <>
            {entries.map(entry => (
                <DetachedWindow
                    key={entry.tabId}
                    windowKey={entry.tabId}
                    title={entry.title}
                    onClosed={() => onWindowClosed(entry)}
                >
                    {entry.kind === "blueprint" ? (
                        <BlueprintEntryTab tabId={entry.tabId} payload={entry.payload} active />
                    ) : (
                        <UISurfaceEditorTab tabId={entry.tabId} payload={entry.payload} active />
                    )}
                </DetachedWindow>
            ))}
        </>
    );
}

/**
 * The `editor.detachedEditorOnClose` preference.
 *
 * Follows the global-state broadcast (see {@link useGlobalSetting}): the setting lives in a
 * separate Settings window, and what it decides is what happens the next time a detached window is
 * closed - which can be the very next thing the author does.
 */
function useDetachedEditorOnClose(): DetachedEditorOnClose {
    return useGlobalSetting(DETACHED_EDITOR_ON_CLOSE_KEY, resolveDetachedEditorOnClose);
}
