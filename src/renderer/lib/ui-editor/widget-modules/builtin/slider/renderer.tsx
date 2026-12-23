import { useCallback, useEffect, useMemo, useRef, type CSSProperties, type PointerEvent } from "react";
import type { UIElement, UILayout } from "@shared/types/ui-editor/document";
import {
    getUISliderChildSlot,
    normalizedSliderValueToMapped,
    sliderValueToNormalized,
    type UISliderOrientation,
} from "@shared/types/ui-editor/slider";
import type { WidgetRendererProps } from "@/lib/ui-editor/widget-modules/types";
import {
    useWidgetRuntimeElementKey,
    useWidgetRuntimeStateStore,
    useWidgetRuntimeStoreValue,
} from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateContext";
import { useWidgetEventDispatch } from "@/lib/ui-editor/widget-modules/shared/useWidgetEventDispatch";
import { getSliderProps } from "./helpers";
import { NAVIGATE_EVENT, type NavigateEventDetail } from "@/lib/ui-editor/runtime/navigation/focusNavigation";
import { useGameNavigationEnabled } from "@/lib/ui-editor/runtime/navigation/gameNavigationContext";

function axisSize(layout: UILayout, orientation: UISliderOrientation): number {
    return Math.max(1, Math.abs(orientation === "horizontal" ? layout.width : layout.height));
}

function layoutWithSliderValue(
    track: UIElement,
    handle: UIElement,
    orientation: UISliderOrientation,
    normalizedValue: number,
): UILayout {
    const trackSize = axisSize(track.layout, orientation);
    const handleSize = axisSize(handle.layout, orientation);
    if (orientation === "horizontal") {
        return {
            ...handle.layout,
            x: track.layout.x + trackSize * normalizedValue - handleSize / 2,
        };
    }
    return {
        ...handle.layout,
        y: track.layout.y + trackSize * (1 - normalizedValue) - handleSize / 2,
    };
}

function eventTargetElement(target: EventTarget | null): Element | null {
    if (target instanceof Element) {
        return target;
    }
    if (target instanceof Node) {
        return target.parentElement;
    }
    return null;
}

function closestUiElementIdInSet(target: EventTarget | null, ids: Set<string>): string | null {
    let element = eventTargetElement(target);
    while (element) {
        const id = element.getAttribute("data-ui-element-id");
        if (id && ids.has(id)) {
            return id;
        }
        element = element.parentElement;
    }
    return null;
}

function findRenderedUiElement(root: Element | null, id: string): HTMLElement | null {
    if (!root) {
        return null;
    }
    for (const element of root.querySelectorAll<HTMLElement>("[data-ui-element-id]")) {
        if (element.getAttribute("data-ui-element-id") === id) {
            return element;
        }
    }
    return null;
}

function pointerAxisPosition(clientX: number, clientY: number, orientation: UISliderOrientation): number {
    return orientation === "horizontal" ? clientX : clientY;
}

function rectAxisStart(rect: DOMRect, orientation: UISliderOrientation): number {
    return orientation === "horizontal" ? rect.left : rect.top;
}

function rectAxisSize(rect: DOMRect, orientation: UISliderOrientation): number {
    return Math.max(1, orientation === "horizontal" ? rect.width : rect.height);
}

function findSliderPart(element: UIElement, document: WidgetRendererProps["document"], wanted: "track" | "handle"): UIElement | null {
    const props = getSliderProps(element);
    const propId = wanted === "track" ? props.trackElementId : props.handleElementId;
    const byProp = propId ? document.elements[propId] : undefined;
    if (byProp && byProp.parentId === element.id) {
        return byProp;
    }
    return element.childrenIds
        .map(id => document.elements[id])
        .find(child => getUISliderChildSlot(child?.extra) === wanted) ?? null;
}

export function SliderRenderer(props: WidgetRendererProps) {
    const { element, document, hostAdapter, renderChildren } = props;
    const dispatchEvent = useWidgetEventDispatch(props.dispatchEvent);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const flushFrameRef = useRef<number | null>(null);
    const valueChangedFrameRef = useRef<number | null>(null);
    const valueChangedInFlightRef = useRef(false);
    const valueChangedPendingRef = useRef<{ value: number; previousValue: number } | null>(null);
    const dragDisposeRef = useRef<(() => void) | null>(null);
    const mountedRef = useRef(true);
    const runtimeStore = useWidgetRuntimeStateStore();
    const runtimeElementKey = useWidgetRuntimeElementKey(element.id);
    const authoredProps = getSliderProps(element);
    const runtimeProps = useWidgetRuntimeStoreValue(store => store.getSliderProperties(runtimeElementKey));
    const sliderProps = getSliderProps({
        ...element,
        props: {
            ...authoredProps,
            ...(runtimeProps ?? {}),
        },
    });
    const valueRef = useRef(sliderProps.value);
    useEffect(() => {
        valueRef.current = sliderProps.value;
    }, [sliderProps.value]);

    const trackElement = useMemo(() => findSliderPart(element, document, "track"), [document, element]);
    const handleElement = useMemo(() => findSliderPart(element, document, "handle"), [document, element]);
    const partIds = useMemo(
        () => new Set([trackElement?.id, handleElement?.id].filter((id): id is string => Boolean(id))),
        [handleElement?.id, trackElement?.id],
    );
    const normalizedValue = sliderValueToNormalized(sliderProps.value, sliderProps);
    const blueprintRuntime = hostAdapter.blueprintRuntime;
    const interactionDisabled = Boolean(element.props?.interactionDisabled);
    const canRunSliderInteraction = Boolean(blueprintRuntime && runtimeStore) && !interactionDisabled;
    // A slider is a stop for the keys only where something moves it with them: navigation's
    // directions. A game without navigation keeps it what it always was, a thing to drag.
    const navigationEnabled = useGameNavigationEnabled();
    const reachableByKeys = canRunSliderInteraction && navigationEnabled;

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            if (flushFrameRef.current !== null) {
                window.cancelAnimationFrame(flushFrameRef.current);
                flushFrameRef.current = null;
            }
            if (valueChangedFrameRef.current !== null) {
                window.cancelAnimationFrame(valueChangedFrameRef.current);
                valueChangedFrameRef.current = null;
            }
            dragDisposeRef.current?.();
        };
    }, []);

    const scheduleSliderFlush = useCallback(() => {
        if (!blueprintRuntime) {
            return;
        }
        if (flushFrameRef.current !== null) {
            return;
        }
        flushFrameRef.current = window.requestAnimationFrame(() => {
            flushFrameRef.current = null;
            void dispatchEvent("flush", {
                element: {
                    surfaceId: blueprintRuntime.surfaceId,
                    elementId: element.id,
                    elementType: element.type,
                },
            });
        });
    }, [blueprintRuntime, dispatchEvent, element.id, element.type]);

    const dispatchCoalescedValueChanged = useCallback(() => {
        if (!blueprintRuntime) {
            valueChangedPendingRef.current = null;
            return;
        }
        if (valueChangedInFlightRef.current) {
            return;
        }
        const payload = valueChangedPendingRef.current;
        if (!payload) {
            return;
        }
        valueChangedPendingRef.current = null;
        valueChangedInFlightRef.current = true;
        void dispatchEvent("valueChanged", payload).finally(() => {
            valueChangedInFlightRef.current = false;
            if (mountedRef.current && valueChangedPendingRef.current) {
                scheduleValueChanged();
            }
        });
    }, [blueprintRuntime, dispatchEvent]);

    const scheduleValueChanged = useCallback(() => {
        if (!blueprintRuntime) {
            valueChangedPendingRef.current = null;
            return;
        }
        if (valueChangedFrameRef.current !== null) {
            return;
        }
        valueChangedFrameRef.current = window.requestAnimationFrame(() => {
            valueChangedFrameRef.current = null;
            dispatchCoalescedValueChanged();
        });
    }, [blueprintRuntime, dispatchCoalescedValueChanged]);

    const queueValueChanged = useCallback((value: number, previousValue: number) => {
        const pending = valueChangedPendingRef.current;
        valueChangedPendingRef.current = {
            value,
            previousValue: pending?.previousValue ?? previousValue,
        };
        scheduleValueChanged();
    }, [scheduleValueChanged]);

    const valueFromPointer = useCallback(
        (clientX: number, clientY: number, pointerOffsetFromHandleCenter = 0): number => {
            const root = rootRef.current;
            const trackNode = trackElement ? findRenderedUiElement(root, trackElement.id) : null;
            const rect = trackNode?.getBoundingClientRect() ?? root?.getBoundingClientRect();
            if (!rect) {
                return valueRef.current;
            }
            const targetCenter =
                pointerAxisPosition(clientX, clientY, sliderProps.orientation) -
                pointerOffsetFromHandleCenter;
            const ratioOnTrack =
                (targetCenter - rectAxisStart(rect, sliderProps.orientation)) /
                rectAxisSize(rect, sliderProps.orientation);
            const ratio =
                sliderProps.orientation === "horizontal"
                    ? ratioOnTrack
                    : 1 - ratioOnTrack;
            return normalizedSliderValueToMapped(ratio, sliderProps);
        },
        [sliderProps, trackElement],
    );

    const pointerOffsetFromHandleCenter = useCallback(
        (clientX: number, clientY: number): number => {
            const root = rootRef.current;
            const handleNode = handleElement ? findRenderedUiElement(root, handleElement.id) : null;
            const rect = handleNode?.getBoundingClientRect();
            if (!rect) {
                return 0;
            }
            const center =
                rectAxisStart(rect, sliderProps.orientation) +
                rectAxisSize(rect, sliderProps.orientation) / 2;
            return pointerAxisPosition(clientX, clientY, sliderProps.orientation) - center;
        },
        [handleElement, sliderProps.orientation],
    );

    const setRuntimeValue = useCallback(
        async (nextValue: number, dispatchChange: boolean) => {
            if (!runtimeStore) {
                return valueRef.current;
            }
            const previousValue = valueRef.current;
            const current = runtimeStore.setSliderProperties(runtimeElementKey, authoredProps, { value: nextValue }).value;
            valueRef.current = current;
            if (current !== previousValue) {
                scheduleSliderFlush();
                if (dispatchChange) {
                    queueValueChanged(current, previousValue);
                }
            }
            return current;
        },
        [authoredProps, queueValueChanged, runtimeElementKey, runtimeStore, scheduleSliderFlush],
    );

    const handlePointerDown = useCallback(
        (event: PointerEvent<HTMLDivElement>) => {
            if (!canRunSliderInteraction || !blueprintRuntime || event.button !== 0) {
                return;
            }
            const hitPartId = partIds.size > 0 ? closestUiElementIdInSet(event.target, partIds) : null;
            if (partIds.size > 0 && !hitPartId) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            dragDisposeRef.current?.();
            // The window this slider is drawn in: a detached editor's canvas is a second document,
            // and the pointer that keeps dragging over there never reaches this realm's `window`.
            const view = event.currentTarget.ownerDocument.defaultView ?? window;

            const dragPointerOffset =
                hitPartId === handleElement?.id
                    ? pointerOffsetFromHandleCenter(event.clientX, event.clientY)
                    : 0;
            let disposed = false;
            let cancelled = false;
            void (async () => {
                const previousValue = valueRef.current;
                const firstValue = await setRuntimeValue(
                    valueFromPointer(event.clientX, event.clientY, dragPointerOffset),
                    false,
                );
                if (cancelled || !mountedRef.current) {
                    return;
                }
                await dispatchEvent("dragStart", { value: firstValue });
                if (!cancelled && mountedRef.current && firstValue !== previousValue) {
                    queueValueChanged(firstValue, previousValue);
                }
            })();

            const dispose = () => {
                if (disposed) {
                    return;
                }
                disposed = true;
                view.removeEventListener("pointermove", onMove);
                view.removeEventListener("pointerup", onUp);
                view.removeEventListener("pointercancel", onUp);
                if (dragDisposeRef.current === cancel) {
                    dragDisposeRef.current = null;
                }
            };
            const cancel = () => {
                cancelled = true;
                dispose();
            };
            const onMove = (moveEvent: globalThis.PointerEvent) => {
                if (disposed) {
                    return;
                }
                moveEvent.preventDefault();
                void setRuntimeValue(
                    valueFromPointer(moveEvent.clientX, moveEvent.clientY, dragPointerOffset),
                    true,
                );
            };
            const onUp = () => {
                if (disposed) {
                    return;
                }
                dispose();
                void dispatchEvent("dragEnd", {
                    value: valueRef.current,
                });
                scheduleSliderFlush();
            };
            dragDisposeRef.current = cancel;
            view.addEventListener("pointermove", onMove, { passive: false });
            view.addEventListener("pointerup", onUp, { once: true });
            view.addEventListener("pointercancel", onUp, { once: true });
        },
        [
            blueprintRuntime,
            canRunSliderInteraction,
            dispatchEvent,
            handleElement?.id,
            partIds,
            pointerOffsetFromHandleCenter,
            queueValueChanged,
            scheduleSliderFlush,
            setRuntimeValue,
            valueFromPointer,
        ],
    );

    // Reachable by keys and a pad like any control, and nudged by the directions along its track
    // while it has the focus; the others move the focus on (see `NAVIGATE_EVENT`). One press is one
    // step, or a twentieth of the range when the steps are too fine to walk.
    useEffect(() => {
        const root = rootRef.current;
        if (!root || !canRunSliderInteraction) {
            return undefined;
        }
        const onNavigate = (event: Event) => {
            const { direction } = (event as CustomEvent<NavigateEventDetail>).detail;
            const sign = sliderProps.orientation === "horizontal"
                ? direction === "right" ? 1 : direction === "left" ? -1 : 0
                : direction === "up" ? 1 : direction === "down" ? -1 : 0;
            if (sign === 0) {
                return;
            }
            event.preventDefault();
            const range = sliderProps.max - sliderProps.min;
            const unit = sliderProps.step > 0 && range / sliderProps.step <= 50 ? sliderProps.step : range / 20;
            void setRuntimeValue(valueRef.current + sign * unit, true);
        };
        root.addEventListener(NAVIGATE_EVENT, onNavigate);
        return () => root.removeEventListener(NAVIGATE_EVENT, onNavigate);
    }, [canRunSliderInteraction, setRuntimeValue, sliderProps.max, sliderProps.min, sliderProps.orientation, sliderProps.step]);

    const handleOverride =
        trackElement && handleElement
            ? {
                  [handleElement.id]: {
                      ...handleElement,
                      layout: layoutWithSliderValue(
                          trackElement,
                          handleElement,
                          sliderProps.orientation,
                          normalizedValue,
                      ),
                      style: {
                          ...(handleElement.style ?? {}),
                          cursor: canRunSliderInteraction
                              ? sliderProps.orientation === "horizontal"
                                  ? "ew-resize"
                                  : "ns-resize"
                              : undefined,
                      },
                  },
              }
            : undefined;

    const hostStyle: CSSProperties = {
        position: "relative",
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        overflow: "visible",
    };

    const fallbackTrackStyle: CSSProperties =
        sliderProps.orientation === "horizontal"
            ? {
                  position: "absolute",
                  left: 16,
                  right: 16,
                  top: "50%",
                  height: 6,
                  transform: "translateY(-50%)",
                  borderRadius: 999,
                  background: "rgba(148, 163, 184, 0.75)",
              }
            : {
                  position: "absolute",
                  top: 16,
                  bottom: 16,
                  left: "50%",
                  width: 6,
                  transform: "translateX(-50%)",
                  borderRadius: 999,
                  background: "rgba(148, 163, 184, 0.75)",
              };
    const fallbackHandleStyle: CSSProperties =
        sliderProps.orientation === "horizontal"
            ? {
                  position: "absolute",
                  left: `calc(16px + (100% - 32px) * ${normalizedValue})`,
                  top: "50%",
                  width: 18,
                  height: 22,
                  transform: "translate(-50%, -50%)",
                  borderRadius: 999,
                  background: "#f8fafc",
                  border: "1px solid rgba(15, 23, 42, 0.2)",
                  boxShadow: "0 4px 12px rgba(15, 23, 42, 0.28)",
              }
            : {
                  position: "absolute",
                  left: "50%",
                  top: `calc(16px + (100% - 32px) * ${1 - normalizedValue})`,
                  width: 22,
                  height: 18,
                  transform: "translate(-50%, -50%)",
                  borderRadius: 999,
                  background: "#f8fafc",
                  border: "1px solid rgba(15, 23, 42, 0.2)",
                  boxShadow: "0 4px 12px rgba(15, 23, 42, 0.28)",
              };

    // The parts are drawn in whatever drawing the slider is - no instance key of their own. They are
    // drawn once per slider, and a key minted here named a drawing that no graph addressing the part
    // could name back, so a write to the handle landed nowhere.
    return (
        <div
            ref={rootRef}
            style={hostStyle}
            onPointerDown={handlePointerDown}
            role={reachableByKeys ? "slider" : undefined}
            tabIndex={reachableByKeys ? 0 : undefined}
            aria-valuemin={reachableByKeys ? sliderProps.min : undefined}
            aria-valuemax={reachableByKeys ? sliderProps.max : undefined}
            aria-valuenow={reachableByKeys ? sliderProps.value : undefined}
            aria-orientation={reachableByKeys ? sliderProps.orientation : undefined}
        >
            {trackElement && renderChildren
                ? renderChildren({
                      childrenIds: [trackElement.id],
                  })
                : <div data-ui-slider-part="track" style={fallbackTrackStyle} />}
            {handleElement && renderChildren
                ? renderChildren({
                      childrenIds: [handleElement.id],
                      elementOverrides: handleOverride,
                  })
                : <div data-ui-slider-part="handle" style={fallbackHandleStyle} />}
        </div>
    );
}
