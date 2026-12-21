/**
 * `ui` from `narraleaf-studio/plugin`, as a plugin in a frame of its own has it.
 *
 * These are Studio's components themselves - the same files Studio's page is built from, so a
 * button in a plugin's view is the button everywhere else, and Studio's stylesheet, which every
 * view links, dresses it the same. Only the ones that are nothing but React and class names are
 * here. A component that opens something over the window (a select's list, a dialog, a context
 * menu, the asset picker) cannot be drawn from inside a view, which ends at its own edge; until
 * Studio draws those on a plugin's behalf, reading one says so.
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

const available = Object.freeze({
    Button,
    IconButton,
    Input,
    TextArea,
    SearchInput,
    InputGroup,
    Switch,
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
    Panel: Object.freeze({
        Root: PluginPanelRoot,
        Header: PluginPanelHeader,
        Toolbar: PluginPanelToolbar,
        Section: PluginPanelSection,
        Row: PluginPanelRow,
        EmptyState: PluginPanelEmptyState,
    }),
});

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
