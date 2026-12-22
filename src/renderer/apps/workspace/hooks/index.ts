// Module loader hook
export { useModuleLoader } from "./useModuleLoader";
export { useWorkspacePlugins } from "./useWorkspacePlugins";

// Editor layout preferences
export { useMaxActiveEditors } from "./useMaxActiveEditors";

// Current project display name
export { useProjectDisplayName } from "./useProjectDisplayName";

// Whether project data is frozen (drives disabled affordances, not correctness)
export { useWorkspaceFrozen } from "./useWorkspaceFrozen";

// The title bar's menus, with the ones naming the same standard menu folded into it
export { useTitleBarActionGroups } from "./useTitleBarActionGroups";

// UI Service hooks
export {
    useUIService,
    useNotifications,
    useActionBarItems,
    usePanels,
    usePanelVisibility,
    useEditorTabs,
    useActiveEditorTab,
    useDialogs,
    useStatusBarItems,
} from "./useUIService";

// Focus management hooks
export { useFocus, useIsFocused, type UseFocusResult } from "./useFocus";
export { useCanvasDeleteKeys } from "./useCanvasDeleteKeys";

// Undo/redo: bind an editor to its stack in HistoryService
export { useHistoryScope } from "./useHistoryScope";
export { usePreviewTabPromotion } from "./usePreviewTabPromotion";

// Keybinding hooks and utilities
export {
    // Hooks
    useKeybinding,
    useKeybindings,
    useKeybindingRegistry,
    // Types
    type UseKeybindingOptions,
    type UseKeybindingsOptions,
    type KeybindingDefinition,
    type KeybindingCondition,
    // Condition utilities
    whenFocused,
    whenTargetFocused,
    whenEditorFocused,
    whenEditorTabsFocused,
    whenNoDialog,
    whenNotIn,
    always,
    never,
    and,
    or,
    not,
    fromGetter,
    contextual,
} from "./keybinding";
