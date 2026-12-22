import { createContext, useContext } from "react";

/**
 * Where a menu or a list that floats over the window is mounted, when that is not the window's
 * body.
 *
 * Studio's own menus go to the body, above everything in the window: they are the author's own
 * doing and nothing should cover them. A menu Studio draws on somebody else's behalf - a plugin's
 * - is not owed that rank, and is mounted in a layer that sits under Studio's dialogs and title
 * bar instead. The component is the same one either way; this says where it lands.
 */
export const FloatingPortalTarget = createContext<HTMLElement | null>(null);

/** The element a floating menu or list portals into, in the document it is drawn in. */
export function useFloatingPortalTarget(doc: Document): HTMLElement {
    return useContext(FloatingPortalTarget) ?? doc.body;
}
