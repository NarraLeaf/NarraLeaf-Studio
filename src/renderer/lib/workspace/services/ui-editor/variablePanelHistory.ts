/**
 * The `historyBlueprintId` a caller passes when it edits registry variables with no blueprint open -
 * the variables panel, which is a project-level surface and has no blueprint of its own.
 *
 * The registry CRUD in `LocalBlueprintService` rides the blueprint history channel, so it needs *an*
 * id even when there is no blueprint involved. An unknown id is harmless by construction:
 * `captureBlueprintHistorySnapshot` returns `blueprint: null` for it, and
 * `restoreBlueprintHistorySnapshot` then runs `delete bpDoc.blueprints[<that id>]`, which is a no-op
 * for an id no blueprint ever had. The registry half of the snapshot still captures and restores
 * normally, which is the part these edits need.
 *
 * That safety rests entirely on the id NOT naming a real blueprint - if it did, an undo of a
 * variable edit would delete that blueprint. Hence one exported constant with a namespaced,
 * non-uuid spelling rather than a string each call site invents.
 *
 * Its own module so the undo routing (`workspaceUndoTarget`) can name the panel's stack without
 * importing the blueprint service.
 */
export const VARIABLE_PANEL_HISTORY_SCOPE_ID = "nls:variable-panel";
