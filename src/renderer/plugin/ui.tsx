import React from "react";
import {
    Accordion,
    AccordionItem,
    AlertModal,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
    Combobox,
    ConfirmModal,
    /**
     * The line that says where a dragged row would land.
     *
     * Exported because it is the app's only drawing of that answer: a plugin list that drew its own
     * would be a second hint reading as a different kind of thing, which is the failure the shared
     * component exists to prevent. Its parent must be positioned.
     */
    DropIndicator,
    ContextMenu,
    ContextMenuSeparator,
    IconButton,
    Input,
    InputGroup,
    InteractiveCard,
    Modal,
    ModalBody,
    ModalFooter,
    ModalHeader,
    NestedAccordion,
    Progress,
    ProgressCircle,
    ProgressIndeterminate,
    SearchInput,
    Select,
    SelectGroup,
    Switch,
    TextArea,
    useContextMenu,
} from "@/lib/components/elements";
import type { AssetSelectorProps } from "@/apps/workspace/modules/assets/components/AssetSelector";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { WordsSourceField } from "@/lib/ui-editor/widget-modules/shared/text/WordsSourceField";
import {
    PluginPanelEmptyState,
    PluginPanelHeader,
    PluginPanelRoot,
    PluginPanelRow,
    PluginPanelSection,
    PluginPanelToolbar,
} from "./uiPanel";

type AssetSelectorComponent = React.ComponentType<AssetSelectorProps>;

let assetSelectorLoader: Promise<AssetSelectorComponent> | null = null;

function loadAssetSelector(): Promise<AssetSelectorComponent> {
    assetSelectorLoader ??= import("@/apps/workspace/modules/assets/components/AssetSelector")
        .then(module => module.AssetSelector);
    return assetSelectorLoader;
}

export function PluginAssetSelector(props: AssetSelectorProps) {
    const [Component, setComponent] = React.useState<AssetSelectorComponent | null>(null);

    React.useEffect(() => {
        let mounted = true;
        void loadAssetSelector().then(component => {
            if (mounted) {
                setComponent(() => component);
            }
        });
        return () => {
            mounted = false;
        };
    }, []);

    if (!Component) {
        return null;
    }
    return <Component {...props} />;
}

export type {
    PluginPanelEmptyStateProps,
    PluginPanelHeaderProps,
    PluginPanelRootProps,
    PluginPanelRowProps,
    PluginPanelSectionProps,
    PluginPanelToolbarProps,
} from "./uiPanel";

export const pluginUi = Object.freeze({
    /**
     * What a plugin's writing controls render as while the project is read-only.
     *
     * Studio's own panels call this, and a plugin surface calling it renders the identical
     * treatment: greyed rather than hidden, one shared reason on hover, and navigation, selection and
     * inspection left completely alone - a frozen project is one the author came to *read*. Route
     * every control that writes through `writes()`, every drag through `gesture()`, and every
     * keybinding or dialog confirm through `run()`.
     *
     * Affordance only. The refusal itself happens at the write boundary whether a plugin opts in or
     * not; what opting in buys is not lying to the author about what will happen. See
     * `services.workspace` for the non-React half.
     */
    useFreezeGuard,
    Button,
    IconButton,
    Input,
    TextArea,
    SearchInput,
    InputGroup,
    Select,
    Combobox,
    SelectGroup,
    Switch,
    Modal,
    ConfirmModal,
    AlertModal,
    ModalHeader,
    ModalBody,
    ModalFooter,
    ContextMenu,
    ContextMenuSeparator,
    useContextMenu,
    /**
     * The line that says where a dragged row would land.
     *
     * Exported because it is the app's only drawing of that answer: a plugin list that drew its own
     * would be a second hint reading as a different kind of thing, which is what the shared
     * component exists to prevent. Its parent must be positioned.
     */
    DropIndicator,
    Progress,
    ProgressIndeterminate,
    ProgressCircle,
    Accordion,
    AccordionItem,
    NestedAccordion,
    Card,
    CardHeader,
    CardTitle,
    CardDescription,
    CardContent,
    CardFooter,
    InteractiveCard,
    AssetSelector: PluginAssetSelector,
    /**
     * Words a player reads, written directly or read from one of the project's translation keys - the
     * same choice, key list and in-place key editing as Studio's own text and button labels. Controlled:
     * `value` is `{ text, key }` with `key` null for words written directly, and `onChange` is
     * handed the next one. Words written directly are translated when the plugin offers them with
     * `app.services.localization.registerWords`; words read from a key are translated as the key.
     */
    WordsField: WordsSourceField,
    Panel: Object.freeze({
        Root: PluginPanelRoot,
        Header: PluginPanelHeader,
        Toolbar: PluginPanelToolbar,
        Section: PluginPanelSection,
        Row: PluginPanelRow,
        EmptyState: PluginPanelEmptyState,
    }),
});

export type PluginUiKit = typeof pluginUi;
