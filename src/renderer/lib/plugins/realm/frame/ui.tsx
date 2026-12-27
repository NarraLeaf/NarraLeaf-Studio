/**
 * `ui` from `narraleaf-studio/plugin`, as a plugin in a frame of its own has it.
 *
 * These are Studio's components themselves - the same files Studio's page is built from, so a
 * button in a plugin's view is the button everywhere else, and Studio's stylesheet, which every
 * view links, dresses it the same.
 *
 * The ones that open something over the window (a select's list, a dialog, a context menu, the
 * asset picker) cannot be drawn from inside a view, which ends at its own edge. Those are
 * stand-ins (`standIns.tsx`): they draw their closed state here and ask Studio to draw the open
 * one, with Studio's own component, in Studio's page. The words field is a stand-in for another
 * reason: it writes to the project's translations, which stays Studio's to do. A name that is
 * not here is refused by name when read.
 *
 * Every file imported here is bundled into a script each plugin can read. The frame build lists
 * them one by one and fails on any other (project/build/pluginFrame.js).
 */

import { Accordion, AccordionItem, NestedAccordion } from "@/lib/components/elements/Accordion";
import { Button, IconButton } from "@/lib/components/elements/Button";
import {
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
    InteractiveCard,
} from "@/lib/components/elements/Card";
import { DropIndicator } from "@/lib/components/elements/DropIndicator";
import { Input, InputGroup, SearchInput, TextArea } from "@/lib/components/elements/Input";
import { Progress, ProgressCircle, ProgressIndeterminate } from "@/lib/components/elements/Progress";
import { SelectGroup } from "@/lib/components/elements/SelectTrigger";
import { Switch } from "@/lib/components/elements/Switch";
import {
    PluginPanelEmptyState,
    PluginPanelHeader,
    PluginPanelRoot,
    PluginPanelRow,
    PluginPanelSection,
    PluginPanelToolbar,
} from "@/plugin/uiPanel";
import { REALM_REFUSALS } from "../protocol";
import { useFreezeGuard } from "./freeze";
import {
    AlertModal,
    AssetSelector,
    Combobox,
    ConfirmModal,
    ContextMenu,
    ContextMenuSeparator,
    Modal,
    ModalBody,
    ModalFooter,
    ModalHeader,
    Select,
    WordsField,
    useContextMenu,
} from "./standIns";

const available = Object.freeze({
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
    AssetSelector,
    WordsField,
    Panel: Object.freeze({
        Root: PluginPanelRoot,
        Header: PluginPanelHeader,
        Toolbar: PluginPanelToolbar,
        Section: PluginPanelSection,
        Row: PluginPanelRow,
        EmptyState: PluginPanelEmptyState,
    }),
});

/**
 * The names that are not Studio's component itself but a stand-in for it: the closed state drawn
 * in the view, and a request to Studio to draw the open one.
 */
export const FRAME_UI_STAND_INS: readonly string[] = [
    "Select",
    "Combobox",
    "Modal",
    "ConfirmModal",
    "AlertModal",
    "ContextMenu",
    "ContextMenuSeparator",
    "useContextMenu",
    "AssetSelector",
    "WordsField",
    "useFreezeGuard",
];

/** The names a plugin can read from `ui` in a frame; everything else is refused by name. */
export const FRAME_UI_COMPONENTS: readonly string[] = Object.keys(available);

/**
 * Reading a component that is not here throws with its name, instead of handing back `undefined`
 * for React to fail on later with a message about element types.
 */
export const frameUi = new Proxy(available, {
    get: (target, key, receiver) => {
        if (typeof key === "symbol" || key in target) {
            return Reflect.get(target, key, receiver);
        }
        throw new Error(`${REALM_REFUSALS.ui} (ui.${key})`);
    },
});
