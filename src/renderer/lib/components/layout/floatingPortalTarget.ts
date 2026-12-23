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

/**
 * The element a floating menu or list was told to portal into, or null for the body of the document
 * it is drawn in. The body is the caller's to read, once there is something to put in it: a control
 * is also rendered to a string, with no document to ask.
 */
export function useFloatingPortalTarget(): HTMLElement | null {
    return useContext(FloatingPortalTarget);
}
