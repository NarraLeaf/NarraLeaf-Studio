import { defineField } from "@/apps/workspace/modules/properties/framework";
import type { InspectorContext, UIInspectorData } from "@/lib/ui-editor/widget-modules/types";
import { ContainerAutoLayoutPanel } from "./ContainerAutoLayoutPanel";

/**
 * The leading section of the container inspector: Figma-style auto layout controls backed by the
 * existing `layoutKind` / `stack*` container props.
 */
export function buildContainerLayoutLeadingFields(_ctx: InspectorContext): unknown[] {
    return [
        defineField<UIInspectorData, any>({
            id: "section.containerLayout",
            type: "custom",
            component: ContainerAutoLayoutPanel,
        }),
    ];
}
