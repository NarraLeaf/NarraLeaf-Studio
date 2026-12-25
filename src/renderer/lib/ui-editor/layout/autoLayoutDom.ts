import { buildUIComponentEditorSurfaceId, readUIComponentSurfaceComponentId } from "@shared/types/ui-editor/componentInstanceKey";

/** Result of measuring one canvas element's box relative to its direct parent, in design pixels. */
export type MeasuredAutoLayoutChildBox = {
    x: number;
    y: number;
    width: number;
    height: number;
};

function escapeAttributeValue(value: string): string {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
        return CSS.escape(value);
    }
    return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function resolveQueryRoot(surfaceId?: string | null): ParentNode | null {
    if (typeof document === "undefined") {
        return null;
    }
    if (!surfaceId) {
        return document;
    }
    const direct = document.querySelector<HTMLElement>(
        `[data-ui-surface-id="${escapeAttributeValue(surfaceId)}"]`,
    );
    if (direct) {
        return direct;
    }
    // Component definitions are laid out under a virtual `component:` id, while the editor tab's
    // DOM shell carries `component-editor:`. Accept both spellings for the same tree.
    const componentId = readUIComponentSurfaceComponentId(surfaceId);
    if (componentId) {
        return document.querySelector<HTMLElement>(
            `[data-ui-surface-id="${escapeAttributeValue(buildUIComponentEditorSurfaceId(componentId))}"]`,
        );
    }
    return null;
}

function orderedElementNodes(root: ParentNode, elementId: string): HTMLElement[] {
    const selector = `[data-ui-element-id="${escapeAttributeValue(elementId)}"]`;
    const nodes = [...root.querySelectorAll<HTMLElement>(selector)];
    // A template drawn in a list row or component placement can repeat the same authored id. The
    // page's own interactive node comes first, matching surfaceMeasurement.
    return [
        ...nodes.filter(node => !node.hasAttribute("data-ui-drawing")),
        ...nodes.filter(node => node.hasAttribute("data-ui-drawing")),
    ];
}

function firstElementNode(elementId: string, surfaceId?: string | null): HTMLElement | null {
    const root = resolveQueryRoot(surfaceId);
    if (!root) {
        return null;
    }
    return orderedElementNodes(root, elementId)[0] ?? null;
}

function findParentChildNodes(
    parentId: string,
    childId: string,
    surfaceId?: string | null,
): { parentNode: HTMLElement; childNode: HTMLElement } | null {
    const root = resolveQueryRoot(surfaceId);
    if (!root) {
        return null;
    }
    const parents = orderedElementNodes(root, parentId);
    const children = orderedElementNodes(root, childId);
    for (const parentNode of parents) {
        for (const childNode of children) {
            if (childNode !== parentNode && parentNode.contains(childNode)) {
                return { parentNode, childNode };
            }
        }
    }
    return null;
}

/** Layout position ignoring transforms; optionally removes scroll to match the visible box. */
function layoutPositionWithin(
    node: HTMLElement,
    ancestor: HTMLElement,
    compensateScroll: boolean,
): { x: number; y: number } | null {
    let x = 0;
    let y = 0;
    let current: HTMLElement | null = node;
    const visited = new Set<HTMLElement>();
    while (current && current !== ancestor) {
        if (visited.has(current)) {
            return null;
        }
        visited.add(current);
        x += current.offsetLeft;
        y += current.offsetTop;
        current = current.offsetParent as HTMLElement | null;
    }
    if (current !== ancestor) {
        return null;
    }
    if (compensateScroll) {
        let scrollLeft = 0;
        let scrollTop = 0;
        for (let el = node.parentElement; el && el !== ancestor; el = el.parentElement) {
            scrollLeft += el.scrollLeft;
            scrollTop += el.scrollTop;
        }
        x -= scrollLeft;
        y -= scrollTop;
    }
    return { x, y };
}

/** Fallback for environments without CSS layout (jsdom), never used when offset parents exist. */
function rectBoxWithin(node: HTMLElement, ancestor: HTMLElement): MeasuredAutoLayoutChildBox | null {
    const nodeRect = node.getBoundingClientRect();
    const ancestorRect = ancestor.getBoundingClientRect();
    const scaleX = ancestor.offsetWidth > 0 && ancestorRect.width > 0 ? ancestorRect.width / ancestor.offsetWidth : 1;
    const scaleY = ancestor.offsetHeight > 0 && ancestorRect.height > 0 ? ancestorRect.height / ancestor.offsetHeight : 1;
    if (!Number.isFinite(scaleX) || !Number.isFinite(scaleY) || scaleX <= 0 || scaleY <= 0) {
        return null;
    }
    const width = node.offsetWidth || nodeRect.width / scaleX;
    const height = node.offsetHeight || nodeRect.height / scaleY;
    if (width <= 0 && height <= 0) {
        return null;
    }
    return {
        x: Math.round(((nodeRect.left - ancestorRect.left) / scaleX) * 100) / 100,
        y: Math.round(((nodeRect.top - ancestorRect.top) / scaleY) * 100) / 100,
        width: Math.round(width * 100) / 100,
        height: Math.round(height * 100) / 100,
    };
}

function measuredBoxWithin(
    node: HTMLElement,
    ancestor: HTMLElement,
    compensateScroll: boolean,
): MeasuredAutoLayoutChildBox | null {
    const width = node.offsetWidth;
    const height = node.offsetHeight;
    if (width <= 0 && height <= 0) {
        return null;
    }
    const position = layoutPositionWithin(node, ancestor, compensateScroll);
    if (!position) {
        // In a real browser a nested visible node has an offsetParent chain to its positioned parent.
        // jsdom has no layout engine, so tests may provide only bounding rects.
        return node.offsetParent === null ? rectBoxWithin(node, ancestor) : null;
    }
    return {
        x: Math.round(position.x * 100) / 100,
        y: Math.round(position.y * 100) / 100,
        width: Math.round(width * 100) / 100,
        height: Math.round(height * 100) / 100,
    };
}

/** The rendered layout size of one canvas element in document pixels, ignoring canvas zoom. */
export function measureAutoLayoutElementSize(
    elementId: string,
    surfaceId?: string | null,
): Pick<MeasuredAutoLayoutChildBox, "width" | "height"> | null {
    const node = firstElementNode(elementId, surfaceId);
    if (!node || (node.offsetWidth <= 0 && node.offsetHeight <= 0)) {
        return null;
    }
    return { width: node.offsetWidth, height: node.offsetHeight };
}

/**
 * Read where a flow child is currently drawn relative to its parent. Used when turning auto layout
 * off or absolute-positioning a child so the element starts from the box the author already sees;
 * transforms are ignored so authored local coordinates stay in document units.
 */
export function measureAutoLayoutChildBox(
    parentId: string,
    childId: string,
    surfaceId?: string | null,
    options: { compensateScroll?: boolean } = {},
): MeasuredAutoLayoutChildBox | null {
    const pair = findParentChildNodes(parentId, childId, surfaceId);
    if (!pair) {
        return null;
    }
    return measuredBoxWithin(pair.childNode, pair.parentNode, options.compensateScroll === true);
}

/**
 * Read an element's box in surface coordinates. Used for cross-parent moves where the element and
 * its destination do not yet share an ancestor, so both can be measured against the surface shell.
 */
export function measureAutoLayoutSurfaceBox(
    elementId: string,
    surfaceId?: string | null,
): MeasuredAutoLayoutChildBox | null {
    const node = firstElementNode(elementId, surfaceId);
    if (!node) {
        return null;
    }
    const resolvedRoot = resolveQueryRoot(surfaceId);
    const shell = resolvedRoot instanceof HTMLElement && resolvedRoot.matches("[data-ui-surface-id]")
        ? resolvedRoot
        : node.closest<HTMLElement>("[data-ui-surface-id]");
    if (!shell) {
        return null;
    }
    // Cross-parent moves leave whatever scroller the element came from, so their destination
    // coordinates describe the box as it is visibly drawn now.
    return measuredBoxWithin(node, shell, true);
}
