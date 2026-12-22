import { NLPROJ_EXT } from "@shared/utils/nlproj";

/**
 * The file the project settings write, as the freeze policy takes it: the project file at the root.
 *
 * Every freeze refuses it, as it refuses a surface that names nothing. What naming it adds is the
 * part of a team project it belongs to, so the settings are switched off for an account whose
 * owners did not give it the game's configuration.
 */
export const PROJECT_SETTINGS_FREEZE_SCOPE: string = NLPROJ_EXT;
