import { createElement } from "react";
import {
    AlignHorizontalJustifyCenter,
    AlignHorizontalJustifyEnd,
    AlignHorizontalJustifyStart,
    AlignHorizontalSpaceAround,
    AlignHorizontalSpaceBetween,
    AlignVerticalJustifyCenter,
    AlignVerticalJustifyEnd,
    AlignVerticalJustifyStart,
    AlignVerticalSpaceAround,
    AlignVerticalSpaceBetween,
} from "lucide-react";
import { defineField } from "@/apps/workspace/modules/properties/framework";
import type { IconButtonSelection } from "@/apps/workspace/modules/properties/framework/types";
import { i18nStore } from "@/lib/i18n";
import type { InspectorContext, UIInspectorData } from "@/lib/ui-editor/widget-modules/types";
import {
    type ContainerStackAlignItems,
    type ContainerStackJustifyContent,
    type ContainerWidgetProps,
} from "@shared/types/ui-editor/container";
import { ContainerAutoLayoutPanel } from "./ContainerAutoLayoutPanel";
import { getContainerProps } from "./helpers";

type D = UIInspectorData;

/** The alignment icons for each axis of the canvas; which one a stack's main axis is follows its direction. */
const AXIS_ICONS = {
    x: {
        start: AlignHorizontalJustifyStart,
        center: AlignHorizontalJustifyCenter,
        end: AlignHorizontalJustifyEnd,
        "space-between": AlignHorizontalSpaceBetween,
        "space-around": AlignHorizontalSpaceAround,
    },
    y: {
        start: AlignVerticalJustifyStart,
        center: AlignVerticalJustifyCenter,
        end: AlignVerticalJustifyEnd,
        "space-between": AlignVerticalSpaceBetween,
        "space-around": AlignVerticalSpaceAround,
    },
} as const;

function hiddenOutsideStack(data: D): boolean {
    return getContainerProps(data.element).layoutKind !== "stack";
}

/**
 * The leading section of the container inspector: Figma-style auto layout controls backed by the
 * existing `layoutKind` / `stack*` container props. The legacy alignment field metadata is kept
 * alongside the panel field so schema readers see the axis-aware icons from upstream.
 */
export function buildContainerLayoutLeadingFields(ctx: InspectorContext): unknown[] {
    const { t } = i18nStore.getTranslator();
    const { element, documentService } = ctx;
    const horizontal = getContainerProps(element).stackDirection === "horizontal";
    const mainIcons = horizontal ? AXIS_ICONS.x : AXIS_ICONS.y;
    const crossIcons = horizontal ? AXIS_ICONS.y : AXIS_ICONS.x;

    const patch = (partial: Partial<ContainerWidgetProps>) => {
        documentService.updateElementProps(element.id, partial);
    };

    const alignItemsField = defineField<D, any>({
        id: "container.stackAlignItems",
        type: "iconButtonGroup",
        mode: "single",
        label: t("widgets.container.alignCross"),
        showLabels: false,
        hidden: hiddenOutsideStack,
        options: [
            { id: "start", icon: createElement(crossIcons.start, { className: "w-4 h-4" }), label: t("widgets.container.start") },
            { id: "center", icon: createElement(crossIcons.center, { className: "w-4 h-4" }), label: t("widgets.container.center") },
            { id: "end", icon: createElement(crossIcons.end, { className: "w-4 h-4" }), label: t("widgets.container.end") },
        ],
        getValue: (data: D) => getContainerProps(data.element).stackAlignItems,
        setValue: (_data: D, value: IconButtonSelection) => {
            if (typeof value !== "string") return;
            patch({ stackAlignItems: value as ContainerStackAlignItems });
        },
    });

    const justifyContentField = defineField<D, any>({
        id: "container.stackJustifyContent",
        type: "iconButtonGroup",
        mode: "single",
        label: t("widgets.container.justifyMain"),
        showLabels: false,
        hidden: hiddenOutsideStack,
        options: [
            { id: "start", icon: createElement(mainIcons.start, { className: "w-4 h-4" }), label: t("widgets.container.start") },
            { id: "center", icon: createElement(mainIcons.center, { className: "w-4 h-4" }), label: t("widgets.container.center") },
            { id: "end", icon: createElement(mainIcons.end, { className: "w-4 h-4" }), label: t("widgets.container.end") },
            {
                id: "space-between",
                icon: createElement(mainIcons["space-between"], { className: "w-4 h-4" }),
                label: t("widgets.container.spaceBetween"),
            },
            {
                id: "space-around",
                icon: createElement(mainIcons["space-around"], { className: "w-4 h-4" }),
                label: t("widgets.container.spaceAround"),
            },
        ],
        getValue: (data: D) => getContainerProps(data.element).stackJustifyContent,
        setValue: (_data: D, value: IconButtonSelection) => {
            if (typeof value !== "string") return;
            patch({ stackJustifyContent: value as ContainerStackJustifyContent });
        },
    });

    const panelField = defineField<D, any>({
        id: "section.containerLayout",
        type: "custom",
        component: ContainerAutoLayoutPanel,
    });

    return [
        Object.assign(panelField, {
            fields: [alignItemsField, justifyContentField],
        }),
    ];
}
