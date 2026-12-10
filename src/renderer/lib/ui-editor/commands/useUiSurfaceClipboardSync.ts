import { useEffect, useSyncExternalStore } from "react";
import { useHostWindow } from "@/lib/components/layout";
import { getUiSurfaceClipboard, subscribeUiSurfaceClipboard } from "./uiSurfaceClipboard";
import { refreshUiSurfaceClipboardFromSystem } from "./uiSurfaceCommands";

/**
 * Whether there is an interface to paste, kept level with the machine's clipboard.
 *
 * Read on mount and whenever the window comes forward, which between them cover every way an
 * interface copied in another project can arrive: the author copies over there, switches here, and
 * pastes. The store subscription covers the other direction - a copy made in this window - so the
 * control appears the moment the menu row is used rather than at the next focus.
 *
 * The panel's Paste is absent rather than greyed while this is false, so the answer has to be
 * synchronous once the read has landed; that is what the in-window mirror is for.
 */
export function useUiSurfaceClipboardPresence(enabled: boolean): boolean {
    const payload = useSyncExternalStore(subscribeUiSurfaceClipboard, getUiSurfaceClipboard, getUiSurfaceClipboard);
    // The window this editor is drawn in - a detached editor's focus events are its own.
    const hostWindow = useHostWindow();

    useEffect(() => {
        if (!enabled || !hostWindow) {
            return undefined;
        }
        const refresh = () => {
            void refreshUiSurfaceClipboardFromSystem();
        };
        refresh();
        hostWindow.addEventListener("focus", refresh);
        return () => hostWindow.removeEventListener("focus", refresh);
    }, [enabled, hostWindow]);

    return enabled && payload != null;
}
