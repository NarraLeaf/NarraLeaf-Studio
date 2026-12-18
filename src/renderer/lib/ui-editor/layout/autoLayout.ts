/**
 * Auto layout sizing rules shared by runtime rendering, the inspector and the canvas.
 *
 * A container's stack/scroll layout is the parent half of auto layout; the child half is stored on
 * `UILayout` (`widthSizing`, `heightSizing`, `positioning`). Keeping the rules here means a menu
 * only offers a sizing mode the renderer can actually honor and a stored mode that stops being
 * valid (leaving a stack, switching to absolute positioning) degrades by rule rather than by luck.
 */

import type { CSSProperties } from "react";
import {
    isLinkedUIComponentElement,
    type UIDocument,
    type UIElement,
    type UILayout,
    type UILayoutSizing,
} from "@shared/types/ui-editor/document";
import type { ContainerLayoutKind, ContainerStackDirection } from "@shared/types/ui-editor/container";
import { getContainerProps } from "@/lib/ui-editor/widget-modules/builtin/container/helpers";
import { isComponentEditorRootElement } from "@/lib/ui-editor/componentEditorRoot";

export type AutoLayoutAxis = "width" | "height";

export type AutoLayoutParentContext = {
    parent: UIElement;
    layoutKind: Extract<ContainerLayoutKind, "stack" | "scroll">;
    direction: ContainerStackDirection;
    widthSizing: UILayoutSizing;
    heightSizing: UILayoutSizing;
};

export function normalizeUILayoutSizing(value: unknown): UILayoutSizing {
    return value === "hug" || value === "fill" ? value : "fixed";
}

export function normalizeUILayoutPositioning(value: unknown): "auto" | "absolute" {
    return value === "absolute" ? "absolute" : "auto";
}

export function getElementSizing(layout: UILayout, axis: AutoLayoutAxis): UILayoutSizing {
    return normalizeUILayoutSizing(axis === "width" ? layout.widthSizing : layout.heightSizing);
}

/** Direct parent container context, whether the child currently flows or is absolutely positioned. */
export function getAutoLayoutParentContext(
    document: UIDocument | null,
    element: UIElement,
): AutoLayoutParentContext | null {
    if (!document || element.parentId == null) {
        return null;
    }
    const parent = document.elements[element.parentId];
    if (!parent || parent.type !== "nl.container") {
        return null;
    }
    const props = getContainerProps(parent);
    if (props.layoutKind !== "stack" && props.layoutKind !== "scroll") {
        return null;
    }
    return {
        parent,
        layoutKind: props.layoutKind,
        direction: props.stackDirection,
        widthSizing: getElementSizing(parent.layout, "width"),
        heightSizing: getElementSizing(parent.layout, "height"),
    };
}

export function isAutoLayoutFlowChild(
    element: UIElement,
    parentContext: AutoLayoutParentContext | null,
): boolean {
    return parentContext != null && normalizeUILayoutPositioning(element.layout.positioning) !== "absolute";
}

/**
 * Widgets whose intrinsic content gives Hug something real to measure.
 *
 * A free container or an image fill has no intrinsic box of its own; offering Hug there would let
 * the element collapse to nothing. Free containers can still Fill an auto layout parent.
 */
export function supportsContentHug(element: UIElement): boolean {
    // A linked instance is a scaled snapshot of a definition, and a component's own root is the
    // fixed frame every placement draws. Neither has an intrinsic DOM box to hug.
    if (isLinkedUIComponentElement(element) || isComponentEditorRootElement(element)) {
        return false;
    }
    if (element.type === "nl.container") {
        return getContainerProps(element).layoutKind === "stack";
    }
    return element.type === "nl.text" || element.type === "nl.button";
}

export function canFillAutoLayoutAxis(document: UIDocument | null, element: UIElement, axis: AutoLayoutAxis): boolean {
    if (!document) {
        return false;
    }
    const parent = getAutoLayoutParentContext(document, element);
    if (!parent) {
        return false;
    }
    if (normalizeUILayoutPositioning(element.layout.positioning) === "absolute") {
        return false;
    }
    // A scroll frame grows its content along the scroll axis, so Fill there would collapse to zero
    // instead of creating scrollable content. The fixed viewport axis can still be filled, whatever
    // the flex direction is.
    const scrollAxis: AutoLayoutAxis = getContainerProps(parent.parent).scrollAxis === "x" ? "width" : "height";
    if (parent.layoutKind === "scroll" && axis === scrollAxis) {
        return false;
    }
    const parentAxisSizing = axis === "width" ? parent.widthSizing : parent.heightSizing;
    return !(supportsContentHug(parent.parent) && parentAxisSizing === "hug");
}

export function getAvailableAutoLayoutSizings(
    document: UIDocument | null,
    element: UIElement,
    axis: AutoLayoutAxis,
): UILayoutSizing[] {
    const options: UILayoutSizing[] = ["fixed"];
    if (supportsContentHug(element)) {
        options.push("hug");
    }
    if (canFillAutoLayoutAxis(document, element, axis)) {
        options.push("fill");
    }
    return options;
}

/**
 * The sizing a renderer should act on. A stored mode that no longer has a valid parent/frame falls
 * back to the authored pixel size so an old value never collapses an element to zero.
 */
export function getEffectiveElementSizing(
    document: UIDocument | null,
    element: UIElement,
    axis: AutoLayoutAxis,
): UILayoutSizing {
    const stored = getElementSizing(element.layout, axis);
    if (stored === "fixed") {
        return "fixed";
    }
    if (stored === "hug") {
        return supportsContentHug(element) ? "hug" : "fixed";
    }
    return canFillAutoLayoutAxis(document, element, axis) ? "fill" : "fixed";
}

export function hasDynamicAutoLayoutSizing(layout: UILayout): boolean {
    return (
        (layout.widthSizing != null && layout.widthSizing !== "fixed")
        || (layout.heightSizing != null && layout.heightSizing !== "fixed")
    );
}

export type AutoLayoutSizingSelection = {
    /** The mode shared by the selection, or `"mixed"` when the elements disagree. */
    value: UILayoutSizing | "mixed";
    /** Modes every selected element can use, in the menu's stable order. */
    options: UILayoutSizing[];
};

/** Resolve the sizing menu for one element or a multi-selection without offering an inert mode. */
export function getAutoLayoutSizingSelection(
    document: UIDocument | null,
    elements: readonly UIElement[],
    axis: AutoLayoutAxis,
): AutoLayoutSizingSelection {
    if (elements.length === 0) {
        return { value: "fixed", options: ["fixed"] };
    }
    const order: readonly UILayoutSizing[] = ["fixed", "hug", "fill"];
    const options = order.filter(mode =>
        elements.every(element => getAvailableAutoLayoutSizings(document, element, axis).includes(mode)),
    );
    const effective = elements.map(element => getEffectiveElementSizing(document, element, axis));
    const value = effective.every(mode => mode === effective[0]) ? effective[0]! : "mixed";
    return { value, options };
}

export type ResolvedAutoLayoutNodeSizing = {
    width?: CSSProperties["width"];
    height?: CSSProperties["height"];
    flexGrow?: number;
    flexShrink?: number;
    flexBasis?: CSSProperties["flexBasis"];
    alignSelf?: CSSProperties["alignSelf"];
    minWidth?: CSSProperties["minWidth"];
    minHeight?: CSSProperties["minHeight"];
};

const FIT_CONTENT = "fit-content" as const;

/**
 * Inline sizing overrides for one element wrapper.
 *
 * Fixed siblings keep their previous flex behavior. Fill uses grow/basis on the main axis and
 * stretch on the cross axis; Hug uses fit-content on either axis. The parent context is passed in
 * by the tree because the renderer already knows whether this node is a flow child.
 */
export function resolveAutoLayoutNodeSizing(input: {
    document: UIDocument | null;
    element: UIElement;
    isRoot: boolean;
    isFlow: boolean;
    parentContext: AutoLayoutParentContext | null;
}): ResolvedAutoLayoutNodeSizing {
    const { document, element, isRoot, isFlow, parentContext } = input;
    if (isRoot) {
        return {};
    }

    const widthMode = getEffectiveElementSizing(document, element, "width");
    const heightMode = getEffectiveElementSizing(document, element, "height");
    const layout = element.layout;

    if (!isFlow || !parentContext) {
        return {
            ...(widthMode === "hug" ? { width: FIT_CONTENT, minWidth: 1 } : { width: Math.abs(layout.width) }),
            ...(heightMode === "hug" ? { height: FIT_CONTENT, minHeight: 1 } : { height: Math.abs(layout.height) }),
        };
    }

    const horizontal = parentContext.direction === "horizontal";
    const mainAxis: AutoLayoutAxis = horizontal ? "width" : "height";
    const crossAxis: AutoLayoutAxis = horizontal ? "height" : "width";
    const mainMode = mainAxis === "width" ? widthMode : heightMode;
    const crossMode = crossAxis === "width" ? widthMode : heightMode;

    const dimension = (axis: AutoLayoutAxis, mode: UILayoutSizing): CSSProperties["width"] | CSSProperties["height"] => {
        if (mode === "hug") {
            return FIT_CONTENT;
        }
        if (mode === "fill") {
            return "auto";
        }
        return Math.abs(axis === "width" ? layout.width : layout.height);
    };

    const mainFill = mainMode === "fill";
    const crossFill = crossMode === "fill";

    return {
        width: dimension("width", widthMode),
        height: dimension("height", heightMode),
        flexGrow: mainFill ? 1 : 0,
        flexShrink: mainFill ? 1 : 0,
        flexBasis: mainFill ? "0px" : "auto",
        alignSelf: crossFill ? "stretch" : "auto",
        minWidth: widthMode === "hug" ? 1 : 0,
        minHeight: heightMode === "hug" ? 1 : 0,
    };
}
