import { createPanelRevealChannel } from "../../search/panelRevealRequest";
import { PROPERTIES_PANEL_ID } from "../propertiesPanelId";

/**
 * A request to show one character's behaviours in the properties panel, scrolled to.
 *
 * Asked for from a line of dialogue: the line is where an author notices what the cast does while
 * someone speaks, and the character's own panel is where that is written.
 */
export const characterBehavioursReveal = createPanelRevealChannel<{ characterId: string }>(`${PROPERTIES_PANEL_ID}:behaviours`);
