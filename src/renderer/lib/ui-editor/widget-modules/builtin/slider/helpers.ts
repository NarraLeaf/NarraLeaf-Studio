import type { UIElement } from "@shared/types/ui-editor/document";
import {
    defaultSliderWidgetProps,
    normalizeSliderProps,
    type UISliderWidgetProps,
} from "@shared/types/ui-editor/slider";

export function getSliderProps(element: UIElement): UISliderWidgetProps {
    return normalizeSliderProps({
        ...defaultSliderWidgetProps,
        ...(element.props ?? {}),
    });
}

/**
 * The patch for an edit of `partial`: those props alone, since `updateElementProps` merges. The rest
 * of the props sent along would be written over what another edit has changed since.
 */
export function patchSliderProps(_element: UIElement, partial: Partial<UISliderWidgetProps>): Record<string, unknown> {
    return { ...partial };
}
