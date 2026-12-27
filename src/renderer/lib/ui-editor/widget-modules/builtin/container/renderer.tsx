import type { CSSProperties } from "react";
import { motion } from "motion/react";
import type { WidgetRendererProps } from "@/lib/ui-editor/widget-modules/types";
import { RectangleChromeRenderer } from "@/lib/ui-editor/widget-modules/shared/chrome/RectangleChromeRenderer";
import {
    resolveContainerAppearanceTransitions,
    resolveContainerRectangleLike,
} from "@/lib/ui-editor/runtime/appearance/AppearanceResolver";
import {
    useWidgetRuntimeElementState,
} from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateContext";
import { variantOverrideIdFor } from "@/lib/ui-editor/hooks/enteredStateContext";
import { useEnteredElementState } from "@/lib/ui-editor/hooks/useEnteredElementState";
import { getContainerProps } from "./helpers";
import {
    containerStackOverlapsSiblings,
    resolveContainerScrollViewportOverflow,
    type ContainerStackAlignItems,
    type ContainerStackJustifyContent,
} from "@shared/types/ui-editor/container";
import type { UIListElementExtra } from "@shared/types/ui-editor/list";
import type { RectangleLikeProps } from "@shared/types/ui-editor/rectangleLike";
import { toRuntimeMotionTransition } from "@/lib/ui-editor/widget-modules/shared/appearance/appearanceMotion";
import { firstTransitionForKeys } from "@/lib/ui-editor/widget-modules/shared/appearance/runtimeMotionHelpers";

function mapAlign(v: ContainerStackAlignItems): CSSProperties["alignItems"] {
    switch (v) {
        case "start":
            return "flex-start";
        case "end":
            return "flex-end";
        case "center":
            return "center";
        default:
            return "flex-start";
    }
}

/** An alignment that gives way to the start edge when there is not room for it. */
function safely(value: string | undefined): string | undefined {
    return value === "center" || value === "flex-end" ? `safe ${value}` : value;
}

function mapJustify(v: ContainerStackJustifyContent): CSSProperties["justifyContent"] {
    switch (v) {
        case "start":
            return "flex-start";
        case "end":
            return "flex-end";
        case "center":
            return "center";
        case "space-between":
            return "space-between";
        case "space-around":
            return "space-around";
        default:
            return "flex-start";
    }
}

/** Attribute selector fragment for `data-nl-stack`; IDs may contain characters special to CSS selectors. */
function nlStackSelectorValue(id: string): string {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
        return CSS.escape(id);
    }
    return id.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function finiteOr(value: number, fallback: number): number {
    return Number.isFinite(value) ? value : fallback;
}

function rectangleWithoutTransform(rectangleLike: RectangleLikeProps): RectangleLikeProps {
    return {
        ...rectangleLike,
        transformOffsetX: 0,
        transformOffsetY: 0,
        transformScale: 1,
        transformRotation: 0,
    };
}

/**
 * `flex-wrap` plus the line packing that has to travel with it.
 *
 * `align-content` is not an authored choice: its initial value spreads the lines over the whole
 * cross axis, so a stack that had just been told to wrap would show its two lines at opposite ends
 * of the box rather than one under the other at the gap the author set. Packing at the start is the
 * only reading of "wrap" that leaves `stackGap` meaning what it says between lines as well as
 * between children, and `stackAlignItems` then reads within each line.
 */
function stackWrapCss(wrap: boolean): CSSProperties {
    return wrap ? { flexWrap: "wrap", alignContent: "flex-start" } : { flexWrap: "nowrap" };
}

/**
 * CSS gap/padding cannot be negative. Negative gap → sibling margins on following flex items; negative padding →
 * non‑positive padding plus compensating negative margins on an inner flex wrapper.
 */
function StackInner({ element, children }: WidgetRendererProps) {
    const p = getContainerProps(element);
    const isRow = p.stackDirection === "horizontal";
    const gapPx = p.stackGap;
    const useNegGap = containerStackOverlapsSiblings(gapPx, p.stackWrap);

    const pt = p.stackPaddingTop;
    const pr = p.stackPaddingRight;
    const pb = p.stackPaddingBottom;
    const pl = p.stackPaddingLeft;
    const hasNegPad = pt < 0 || pr < 0 || pb < 0 || pl < 0;

    const flexBox: CSSProperties = {
        display: "flex",
        flexDirection: isRow ? "row" : "column",
        ...stackWrapCss(p.stackWrap),
        gap: useNegGap ? 0 : Math.max(0, gapPx),
        alignItems: mapAlign(p.stackAlignItems),
        justifyContent: mapJustify(p.stackJustifyContent),
        overflow: "visible",
        minWidth: 0,
        minHeight: 0,
    };

    const padPos: CSSProperties = {
        paddingTop: Math.max(0, pt),
        paddingRight: Math.max(0, pr),
        paddingBottom: Math.max(0, pb),
        paddingLeft: Math.max(0, pl),
    };

    const padNegMargins: CSSProperties = {
        marginTop: Math.min(0, pt),
        marginRight: Math.min(0, pr),
        marginBottom: Math.min(0, pb),
        marginLeft: Math.min(0, pl),
    };

    const negGapCss =
        useNegGap &&
        `[data-nl-stack="${nlStackSelectorValue(element.id)}"] > * + * { ${isRow ? "margin-left" : "margin-top"}: ${gapPx}px !important; }`;

    if (!hasNegPad) {
        const style: CSSProperties = {
            width: "100%",
            height: "100%",
            boxSizing: "border-box",
            position: "relative",
            ...flexBox,
            ...padPos,
        };
        return (
            <>
                {negGapCss ? <style dangerouslySetInnerHTML={{ __html: negGapCss }} /> : null}
                <div data-nl-stack={element.id} style={style}>
                    {children}
                </div>
            </>
        );
    }

    const shell: CSSProperties = {
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        position: "relative",
        display: "flex",
        flexDirection: "column",
        ...padPos,
    };

    const inner: CSSProperties = {
        ...flexBox,
        ...padNegMargins,
        flex: 1,
        minWidth: 0,
        minHeight: 0,
    };

    return (
        <>
            {negGapCss ? <style dangerouslySetInnerHTML={{ __html: negGapCss }} /> : null}
            <div style={shell}>
                <div data-nl-stack={element.id} style={inner}>
                    {children}
                </div>
            </div>
        </>
    );
}

function ScrollInner({ element, children }: WidgetRendererProps) {
    const p = getContainerProps(element);
    const innerDir = p.stackDirection === "horizontal" ? "row" : "column";
    const isRow = innerDir === "row";
    const gapPx = p.stackGap;
    const useNegGap = containerStackOverlapsSiblings(gapPx, p.stackWrap);

    const pt = p.stackPaddingTop;
    const pr = p.stackPaddingRight;
    const pb = p.stackPaddingBottom;
    const pl = p.stackPaddingLeft;
    const hasNegPad = pt < 0 || pr < 0 || pb < 0 || pl < 0;

    const padPos: CSSProperties = {
        paddingTop: Math.max(0, pt),
        paddingRight: Math.max(0, pr),
        paddingBottom: Math.max(0, pb),
        paddingLeft: Math.max(0, pl),
    };

    const padNegMargins: CSSProperties = {
        marginTop: Math.min(0, pt),
        marginRight: Math.min(0, pr),
        marginBottom: Math.min(0, pb),
        marginLeft: Math.min(0, pl),
    };

    // Keep the content box at least as large as the viewport so the author's alignment and packing
    // have free space when the content is short. `height`/`width` stay auto, so overflowing content
    // still grows the flex container and remains scrollable instead of being squeezed into it.
    const dirMin: CSSProperties =
        innerDir === "column" ? { minWidth: "100%", minHeight: "100%" } : { minHeight: "100%", minWidth: 0 };

    // Children wrap against the main axis, and a column of children has no main size to wrap
    // against here: it is a block box in the viewport, so its block size follows its content and
    // grows for ever instead of breaking. A row needs nothing - a block box already fills the
    // inline axis. Logical rather than `height`, because a stack inside a vertical writing mode
    // inherits it and its `column` runs across the screen.
    const wrapMainSize: CSSProperties =
        p.stackWrap && innerDir === "column" ? { blockSize: "100%" } : {};

    // `safe`: content longer than the viewport starts at its start. Centred or packed to the end it
    // would run off the leading edge instead, where no scrolling reaches it.
    const scrollJustify = safely(mapJustify(p.stackJustifyContent));
    const scrollAlign = safely(mapAlign(p.stackAlignItems));

    const scrollFlex: CSSProperties = {
        display: "flex",
        flexDirection: innerDir,
        ...stackWrapCss(p.stackWrap),
        alignItems: scrollAlign,
        justifyContent: scrollJustify,
        gap: useNegGap ? 0 : Math.max(0, gapPx),
        ...padPos,
        ...dirMin,
        ...wrapMainSize,
    };

    const scrollFlexBleed: CSSProperties = {
        display: "flex",
        flexDirection: innerDir,
        ...stackWrapCss(p.stackWrap),
        alignItems: scrollAlign,
        justifyContent: scrollJustify,
        gap: useNegGap ? 0 : Math.max(0, gapPx),
        ...padNegMargins,
        ...dirMin,
        flex: 1,
        minWidth: 0,
        minHeight: 0,
    };

    const scrollOverflow = resolveContainerScrollViewportOverflow(p.scrollAxis);
    const viewport: CSSProperties = {
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        position: "relative",
        overflowX: scrollOverflow.overflowX,
        overflowY: scrollOverflow.overflowY,
    };

    const negGapCss =
        useNegGap &&
        `[data-nl-stack="${nlStackSelectorValue(element.id)}"] > * + * { ${isRow ? "margin-left" : "margin-top"}: ${gapPx}px !important; }`;

    if (!hasNegPad) {
        return (
            <>
                {negGapCss ? <style dangerouslySetInnerHTML={{ __html: negGapCss }} /> : null}
                <div style={viewport}>
                    <div data-nl-stack={element.id} style={scrollFlex}>
                        {children}
                    </div>
                </div>
            </>
        );
    }

    // Negative padding uses an outer shell with positive padding only. A fixed `width: 100%` on that shell caps
    // scrollWidth at the viewport when inner flex content overflows on the x axis, so trailing positive horizontal
    // padding is not included in the scrollable extent. Use `width: max-content` + `minWidth: 100%` for x-scroll;
    // y-scroll keeps width 100% + minHeight 100% (height stays content-driven via the inner flex column).
    const scrollAxis = p.scrollAxis;
    const negPadShellSizing: CSSProperties =
        scrollAxis === "x"
            ? {
                  width: "max-content",
                  minWidth: "100%",
                  minHeight: "100%",
              }
            : {
                  width: "100%",
                  minHeight: "100%",
              };

    return (
        <>
            {negGapCss ? <style dangerouslySetInnerHTML={{ __html: negGapCss }} /> : null}
            <div style={viewport}>
                <div
                    style={{
                        boxSizing: "border-box",
                        display: "flex",
                        flexDirection: "column",
                        ...negPadShellSizing,
                        ...padPos,
                    }}
                >
                    <div data-nl-stack={element.id} style={scrollFlexBleed}>
                        {children}
                    </div>
                </div>
            </div>
        </>
    );
}

export function ContainerRenderer(props: WidgetRendererProps) {
    const { element, children, useAppearanceInspectorPreview } = props;
    const enteredState = useEnteredElementState(element.id, useAppearanceInspectorPreview === true);
    const p = getContainerProps(element);
    const runtimeState = useWidgetRuntimeElementState(element.id);
    const listScopedVariantId =
        typeof (element.extra as UIListElementExtra | undefined)?.runtimeVariantOverrideId === "string"
            ? (element.extra as UIListElementExtra).runtimeVariantOverrideId
            : null;
    const clip = p.clipContent;
    const resolveCtx = {
        variantOverrideId: variantOverrideIdFor(enteredState, listScopedVariantId, runtimeState.variantOverrideId),
        signals: runtimeState.signals,
    };
    const rectangleLike = resolveContainerRectangleLike(element, p.appearance ?? undefined, resolveCtx);
    const appearanceTransitions = resolveContainerAppearanceTransitions(p.appearance ?? undefined, resolveCtx);

    // Free layout: treat the container as a local coordinate system. Its transform moves chrome and absolute
    // children together, matching the intuitive "group transform" behavior for absolute layouts.
    // Host stays overflow: visible so chrome box-shadow / filter are not clipped; when clipContent is on, only the
    // children layer clips (same bounds as the host).
    if (p.layoutKind === "free") {
        // Zero while a state is entered: the wrapper is carrying the offsets so that the node the
        // editor selects and measures is the node the element is drawn at.
        const offsetX = enteredState ? 0 : finiteOr(rectangleLike.transformOffsetX, 0);
        const offsetY = enteredState ? 0 : finiteOr(rectangleLike.transformOffsetY, 0);
        const resolvedScale = finiteOr(rectangleLike.transformScale, 1);
        const scale = resolvedScale > 0 ? resolvedScale : 1;
        const rotation = finiteOr(rectangleLike.transformRotation, 0);
        const offsetTransitionX = firstTransitionForKeys(appearanceTransitions, ["transformOffsetX"]);
        const offsetTransitionY = firstTransitionForKeys(appearanceTransitions, ["transformOffsetY"]);
        const scaleTransition = firstTransitionForKeys(appearanceTransitions, ["transformScale"]);
        const rotationTransition = firstTransitionForKeys(appearanceTransitions, ["transformRotation"]);
        const hostAnimate = {
            x: offsetX,
            y: offsetY,
            scale,
            rotate: rotation,
        };
        const hostTransition: Record<string, unknown> = {};
        if (offsetTransitionX) {
            hostTransition.x = toRuntimeMotionTransition(offsetTransitionX);
        }
        if (offsetTransitionY) {
            hostTransition.y = toRuntimeMotionTransition(offsetTransitionY);
        }
        if (scaleTransition) {
            hostTransition.scale = toRuntimeMotionTransition(scaleTransition);
        }
        if (rotationTransition) {
            hostTransition.rotate = toRuntimeMotionTransition(rotationTransition);
        }
        const hostMotionActive = Object.keys(hostTransition).length > 0;
        const hostStyle: CSSProperties = {
            position: "relative",
            width: "100%",
            height: "100%",
            boxSizing: "border-box",
            overflow: "visible",
            transformOrigin: "center center",
        };
        const hostStaticStyle: CSSProperties = {
            ...hostStyle,
            transform: `translate(${offsetX}px, ${offsetY}px) scale(${scale}) rotate(${rotation}deg)`,
        };
        const chromeLayerStyle: CSSProperties = {
            position: "absolute",
            inset: 0,
            zIndex: 0,
            pointerEvents: "none",
        };
        const childrenLayerStyle: CSSProperties = {
            position: "absolute",
            inset: 0,
            zIndex: 1,
            pointerEvents: "auto",
            overflow: clip ? "hidden" : "visible",
        };
        const chromeRectangleLike = rectangleWithoutTransform(rectangleLike);
        const chromeAppearanceTransitions = {
            ...appearanceTransitions,
            transformOffsetX: undefined,
            transformOffsetY: undefined,
            transformScale: undefined,
            transformRotation: undefined,
        };
        const content = (
            <>
                <div style={chromeLayerStyle}>
                    <RectangleChromeRenderer
                        {...props}
                        clipContent={false}
                        rectangleLike={chromeRectangleLike}
                        appearanceTransitions={chromeAppearanceTransitions}
                    >
                        {null}
                    </RectangleChromeRenderer>
                </div>
                <div style={childrenLayerStyle}>{children}</div>
            </>
        );
        return hostMotionActive ? (
            <motion.div style={hostStyle} initial={false} animate={hostAnimate} transition={hostTransition}>
                {content}
            </motion.div>
        ) : (
            <div style={hostStaticStyle}>{content}</div>
        );
    }

    // Stack: flex inner uses overflow visible; optional clip is only on RectangleChromeRenderer.
    // Scroll: single-axis viewport overflow is owned by ScrollInner (see resolveContainerScrollViewportOverflow);
    // clipContent still clips the outer chrome + viewport stack to the container box when true.
    const inner = p.layoutKind === "scroll" ? <ScrollInner {...props} /> : <StackInner {...props} />;

    return (
        <RectangleChromeRenderer
            {...props}
            clipContent={clip}
            rectangleLike={rectangleLike}
            appearanceTransitions={appearanceTransitions}
        >
            {inner}
        </RectangleChromeRenderer>
    );
}
