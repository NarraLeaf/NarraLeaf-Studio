import {
    useCallback,
    useEffect,
    useRef,
    type CSSProperties,
    type ChangeEvent,
    type KeyboardEvent,
} from "react";
import { motion } from "motion/react";
import { effectTextShadowStoredToCss } from "@shared/types/ui-editor/effects";
import {
    clampTextInputValue,
    resolveTextInputRuntimeValue,
    type UITextInputMode,
} from "@shared/types/ui-editor/textInput";
import type { WidgetRendererProps } from "@/lib/ui-editor/widget-modules/types";
import {
    useWidgetRuntimeElementKey,
    useWidgetRuntimeElementState,
    useWidgetRuntimeStateStore,
    useWidgetRuntimeStoreValue,
} from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateContext";
import {
    buttonResolvedVisualToRectangleLike,
    resolveButtonAppearanceTransitions,
    resolveButtonVisualProps,
} from "@/lib/ui-editor/runtime/appearance/AppearanceResolver";
import { RectangleChromeRenderer } from "@/lib/ui-editor/widget-modules/shared/chrome/RectangleChromeRenderer";
import { colorValueToCss, parseColorValue } from "@/apps/workspace/modules/properties/framework/utils/colorUtils";
import { toRuntimeMotionTransition } from "@/lib/ui-editor/widget-modules/shared/appearance/appearanceMotion";
import { firstTransitionForKeys } from "@/lib/ui-editor/widget-modules/shared/appearance/runtimeMotionHelpers";
import { variantOverrideIdFor } from "@/lib/ui-editor/hooks/enteredStateContext";
import { useEnteredElementState } from "@/lib/ui-editor/hooks/useEnteredElementState";
import { useEditorFontFamily } from "@/lib/workspace/hooks/useEditorFontFamily";
import { useLocalizedWidgetText } from "@/lib/ui-editor/runtime/localization/GameLocalizationContext";
import { BLUEPRINT_EVENTS_DISABLED_ATTR } from "@/lib/ui-editor/runtime/blueprintEventTargeting";
import type { UIListElementExtra } from "@shared/types/ui-editor/list";
import { useWidgetEventDispatch } from "@/lib/ui-editor/widget-modules/shared/useWidgetEventDispatch";
import { isUsableAppearanceModel } from "@/lib/ui-editor/widget-modules/shared/appearance/initialAppearanceModel";
import { getTextInputProps, TEXT_INPUT_SITE, withPropsTypography } from "./helpers";
import { isImeKeyEvent } from "@/lib/utils/imeComposition";

/**
 * `number` constrains the accepted characters only; `type="number"` is deliberately not used because
 * its DOM value goes empty on partial input ("-", "1.") and it paints spinners over the chrome.
 * Partial input is kept typable: a lone "-" or a trailing "." survives until the next keystroke.
 */
function coerceInputModeText(mode: UITextInputMode, raw: string): string {
    if (mode !== "number") {
        return raw;
    }
    const stripped = raw.replace(/[^0-9.-]/g, "");
    const negative = stripped.startsWith("-");
    const body = stripped.replace(/-/g, "");
    const firstDot = body.indexOf(".");
    const singleDot =
        firstDot < 0 ? body : body.slice(0, firstDot + 1) + body.slice(firstDot + 1).replace(/\./g, "");
    return negative ? `-${singleDot}` : singleDot;
}

export function TextInputRenderer(props: WidgetRendererProps) {
    const { element, hostAdapter, useAppearanceInspectorPreview } = props;
    const dispatchEvent = useWidgetEventDispatch(props.dispatchEvent);
    const flushFrameRef = useRef<number | null>(null);
    const valueChangedFrameRef = useRef<number | null>(null);
    const valueChangedInFlightRef = useRef(false);
    const valueChangedPendingRef = useRef<{ value: string; previousValue: string } | null>(null);
    const runtimeStore = useWidgetRuntimeStateStore();
    const runtimeElementKey = useWidgetRuntimeElementKey(element.id);
    const p = getTextInputProps(element);
    const appearance = p.appearance && isUsableAppearanceModel(p.appearance) ? withPropsTypography(p.appearance, p) : undefined;
    // The player's text lives in the runtime store for the session; `props.value` is only the value
    // the author set as a starting point and is never written back to the document.
    const runtimeValue = useWidgetRuntimeStoreValue(store => store.getTextInputProperties(runtimeElementKey));
    const value = (runtimeValue ?? resolveTextInputRuntimeValue(p)).value;
    const valueRef = useRef(value);
    useEffect(() => {
        valueRef.current = value;
    }, [value]);

    const interactionDisabled = Boolean(p.disabled || p.interactionDisabled);
    const enteredState = useEnteredElementState(element.id, useAppearanceInspectorPreview === true);
    const runtimeState = useWidgetRuntimeElementState(element.id, interactionDisabled);
    const listScopedVariantId =
        typeof (element.extra as UIListElementExtra | undefined)?.runtimeVariantOverrideId === "string"
            ? (element.extra as UIListElementExtra).runtimeVariantOverrideId
            : null;
    const resolveCtx = {
        variantOverrideId: variantOverrideIdFor(enteredState, listScopedVariantId, runtimeState.variantOverrideId),
        signals: runtimeState.signals,
    };
    const v = resolveButtonVisualProps({
        ...element,
        props: {
            ...element.props,
            fontAssetId: p.fontAssetId,
            fontSize: p.fontSize,
            fontWeight: p.fontWeight,
            color: p.color,
            lineHeight: p.lineHeight,
        },
    }, appearance, resolveCtx);
    const appearanceTransitions = resolveButtonAppearanceTransitions(appearance, resolveCtx);
    const rl = buttonResolvedVisualToRectangleLike(v);

    const blueprintRuntime = hostAdapter.blueprintRuntime;
    // The editor canvas mounts a runtime store too — `blueprintRuntime` is the editor-vs-game
    // discriminator. On the canvas the author drags and selects the field; they never type into it.
    const canRunInteraction = Boolean(blueprintRuntime && runtimeStore);

    useEffect(() => () => {
        if (flushFrameRef.current !== null) {
            window.cancelAnimationFrame(flushFrameRef.current);
            flushFrameRef.current = null;
        }
        if (valueChangedFrameRef.current !== null) {
            window.cancelAnimationFrame(valueChangedFrameRef.current);
            valueChangedFrameRef.current = null;
        }
    }, []);

    const scheduleTextInputFlush = useCallback(() => {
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
            if (valueChangedPendingRef.current) {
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

    /** Coalesce a keystroke burst into one event, but keep the burst's original previous value. */
    const queueValueChanged = useCallback((nextValue: string, previousValue: string) => {
        const pending = valueChangedPendingRef.current;
        valueChangedPendingRef.current = {
            value: nextValue,
            previousValue: pending?.previousValue ?? previousValue,
        };
        scheduleValueChanged();
    }, [scheduleValueChanged]);

    const setRuntimeValue = useCallback(
        (nextValue: string, dispatchChange: boolean): string => {
            if (!runtimeStore) {
                return valueRef.current;
            }
            const previousValue = valueRef.current;
            const current = runtimeStore.setTextInputProperties(runtimeElementKey, p, { value: nextValue }).value;
            valueRef.current = current;
            if (current !== previousValue) {
                scheduleTextInputFlush();
                if (dispatchChange) {
                    queueValueChanged(current, previousValue);
                }
            }
            return current;
        },
        [p, queueValueChanged, runtimeElementKey, runtimeStore, scheduleTextInputFlush],
    );

    const handleChange = useCallback(
        (event: ChangeEvent<HTMLInputElement>) => {
            if (!canRunInteraction || interactionDisabled) {
                return;
            }
            const next = clampTextInputValue(coerceInputModeText(p.inputMode, event.target.value), p.maxLength);
            const applied = setRuntimeValue(next, true);
            // A controlled input only re-renders when the store value actually moved, so a rejected
            // keystroke (max length reached, illegal character) would otherwise stay in the DOM.
            if (event.target.value !== applied) {
                event.target.value = applied;
            }
        },
        [canRunInteraction, interactionDisabled, p.inputMode, p.maxLength, setRuntimeValue],
    );

    const handleKeyDown = useCallback(
        (event: KeyboardEvent<HTMLInputElement>) => {
            if (!canRunInteraction || interactionDisabled || !blueprintRuntime || event.key !== "Enter") {
                return;
            }
            // The Enter that confirms an IME conversion is not the player submitting. Naming the
            // protagonist is standard fare in a Japanese release, and without this the field would
            // hand over the unconverted kana the moment the reader confirmed the kanji.
            if (isImeKeyEvent(event)) {
                return;
            }
            // No stopPropagation, because nothing downstream needs stopping: every keyboard
            // listener the game puts on `window`, this widget's own `On Key Down` included, already
            // ignores a key typed into a text field (`isTextEntryTarget`).
            event.preventDefault();
            void dispatchEvent("submit", {
                value: valueRef.current,
            });
        },
        [blueprintRuntime, canRunInteraction, dispatchEvent, interactionDisabled],
    );

    const displayPlaceholder = useLocalizedWidgetText({
        site: TEXT_INPUT_SITE,
        elementId: element.id,
        sourceText: p.placeholder,
        localizationKey: p.placeholderLocalizationKey ?? undefined,
    });

    const { cssFamily: editorFontFamily } = useEditorFontFamily(v.fontAssetId);
    const textShadow = effectTextShadowStoredToCss(v.effects.effectTextShadow);
    const resolvedCursor =
        interactionDisabled
            ? "not-allowed"
            : v.cursor !== "auto"
              ? v.cursor
              : canRunInteraction
                ? "text"
                : "default";

    const paddedShell: CSSProperties = {
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        minHeight: 0,
        minWidth: 0,
    };
    const innerAnimate = {
        paddingTop: v.paddingY,
        paddingBottom: v.paddingY,
        paddingLeft: v.paddingX,
        paddingRight: v.paddingX,
    };
    const paddingTransition = firstTransitionForKeys(appearanceTransitions, ["paddingX", "paddingY"]);
    const innerTransition =
        paddingTransition != null
            ? {
                  paddingTop: toRuntimeMotionTransition(paddingTransition),
                  paddingBottom: toRuntimeMotionTransition(paddingTransition),
                  paddingLeft: toRuntimeMotionTransition(paddingTransition),
                  paddingRight: toRuntimeMotionTransition(paddingTransition),
              }
            : undefined;
    const paddingMotionActive = innerTransition != null;

    // Resolved rather than handed to CSS as stored: the field's colour can be a brand link, and an
    // `nlbrand:` token in a `color` declaration is dropped by the browser, leaving the input to
    // inherit whatever is behind it.
    const inputColor = colorValueToCss(parseColorValue(v.color, { hex: "#FFFFFF", alpha: 1 }));

    const inputStyle: CSSProperties = {
        flex: 1,
        width: "100%",
        minWidth: 0,
        margin: 0,
        padding: 0,
        border: "none",
        outline: "none",
        background: "transparent",
        boxSizing: "border-box",
        fontSize: v.fontSize,
        fontWeight: v.fontWeight,
        color: inputColor,
        textAlign: p.textAlign,
        lineHeight: v.lineHeight,
        cursor: "inherit",
        fontFamily: editorFontFamily ?? "inherit",
        ...(textShadow ? { textShadow } : {}),
        // Design time: the field must not eat the pointer, or the author cannot select or drag it.
        ...(canRunInteraction ? {} : { pointerEvents: "none", userSelect: "none" }),
    };

    const inputNode = (
        <input
            data-ui-text-input="true"
            type={p.inputMode === "password" ? "password" : "text"}
            inputMode={p.inputMode === "number" ? "numeric" : "text"}
            value={value}
            placeholder={displayPlaceholder}
            // Max length is measured in code points ("👍" counts once), which the DOM attribute
            // cannot express — `clampTextInputValue` owns the limit instead.
            readOnly={!canRunInteraction || p.readOnly}
            disabled={interactionDisabled}
            tabIndex={canRunInteraction ? undefined : -1}
            aria-hidden={canRunInteraction ? undefined : true}
            autoComplete="off"
            spellCheck={false}
            draggable={false}
            style={inputStyle}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
        />
    );

    const blueprintEventRootProps = {
        [BLUEPRINT_EVENTS_DISABLED_ATTR]: interactionDisabled ? "true" : undefined,
    } as Record<string, string | undefined>;

    return (
        <RectangleChromeRenderer
            {...props}
            rectangleLike={rl}
            clipContent={v.clipContent}
            appearanceTransitions={appearanceTransitions}
            rootOpacityFactor={interactionDisabled ? 0.45 : 1}
            extraRootStyle={{
                position: "absolute",
                inset: 0,
                cursor: resolvedCursor,
            }}
            extraRootProps={blueprintEventRootProps}
        >
            {paddingMotionActive ? (
                <motion.div style={paddedShell} animate={innerAnimate} transition={innerTransition}>
                    {inputNode}
                </motion.div>
            ) : (
                <div
                    style={{
                        ...paddedShell,
                        paddingTop: v.paddingY,
                        paddingBottom: v.paddingY,
                        paddingLeft: v.paddingX,
                        paddingRight: v.paddingX,
                    }}
                >
                    {inputNode}
                </div>
            )}
        </RectangleChromeRenderer>
    );
}
