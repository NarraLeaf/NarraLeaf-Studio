import {
    Children,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type CSSProperties,
    type ChangeEvent,
    type FocusEvent,
    type KeyboardEvent,
    type MouseEvent,
} from "react";
import { motion } from "motion/react";
import { effectTextShadowStoredToCss } from "@shared/types/ui-editor/effects";
import { resolveUITextRuns } from "@shared/types/ui-editor/textRuns";
import { uiTextRuntimeOriginOf, uiTextRuntimeUnitOf } from "@shared/types/ui-editor/textSource";
import type { WidgetRendererProps } from "@/lib/ui-editor/widget-modules/types";
import { colorValueToCss, parseColorValue } from "@/apps/workspace/modules/properties/framework/utils/colorUtils";
import { useEditorFontFamily } from "@/lib/workspace/hooks/useEditorFontFamily";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { isUIElementSelection } from "@/lib/workspace/services/ui/UIStore";
import {
    lineWrapCss,
    textVerticalAlignToJustifyContent,
} from "@/lib/ui-editor/widget-modules/shared/text/textLayoutCss";
import { TextRunsBody, useTextRunWords } from "@/lib/ui-editor/widget-modules/shared/text/TextRuns";
import {
    buttonResolvedVisualToRectangleLike,
    resolveButtonCursor,
    resolveButtonAppearanceTransitions,
    resolveButtonVisualProps,
} from "@/lib/ui-editor/runtime/appearance/AppearanceResolver";
import {
    useRecordDrawnBoundWords,
    useWidgetRuntimeElementState,
} from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateContext";
import { beginOrExplainInlineTextEdit, resolveInlineTextEditHost } from "@/lib/ui-editor/interaction/inlineTextEdit";
import { consumeSuppressNextCanvasWidgetDoubleClick } from "@/lib/ui-editor/interaction/containerDrillSelection";
import { getSingleSelectedElementId } from "@/lib/ui-editor/interaction/surfaceInlineTextEditActivation";
import { variantOverrideIdFor } from "@/lib/ui-editor/hooks/enteredStateContext";
import { useEnteredElementState } from "@/lib/ui-editor/hooks/useEnteredElementState";
import { toRuntimeMotionTransition } from "@/lib/ui-editor/widget-modules/shared/appearance/appearanceMotion";
import { firstTransitionForKeys } from "@/lib/ui-editor/widget-modules/shared/appearance/runtimeMotionHelpers";
import { RectangleChromeRenderer } from "@/lib/ui-editor/widget-modules/shared/chrome/RectangleChromeRenderer";
import { BLUEPRINT_EVENTS_DISABLED_ATTR } from "@/lib/ui-editor/runtime/blueprintEventTargeting";
import { useLocalizedWidgetText } from "@/lib/ui-editor/runtime/localization/GameLocalizationContext";
import { getEffectiveElementSizing } from "@/lib/ui-editor/layout/autoLayout";
import {
    designTimeDanglingKeyOf,
    designTimeKeyOf,
    designTimeTextOf,
    writeDesignTimeLocalizationKeySourceText,
} from "@/lib/ui-editor/runtime/localization/designTimeKeys";
import type { UIElement } from "@shared/types/ui-editor/document";
import { BUTTON_SITE, buttonLabelPatch, getButtonProps } from "./helpers";
import type { UIListElementExtra } from "@shared/types/ui-editor/list";
import {
    debugUIDoubleClick,
    describeDoubleClickTarget,
} from "@/lib/ui-editor/interaction/doubleClickDebug";
import { isImeKeyEvent } from "@/lib/utils/imeComposition";

const OPENING_BLUR_GRACE_MS = 300;

/**
 * The words the canvas shows for a button - its key's, when it is read from one - and what an
 * in-place edit starts from.
 */
function designTimeLabelOf(element: UIElement): string {
    const props = getButtonProps(element);
    return designTimeTextOf(BUTTON_SITE, props.localizationKey, props.label);
}

function commitButtonLabelEditValue(documentService: UIDocumentService, elementId: string, nextLabel: string): void {
    const docEl = documentService.getDocument().elements[elementId];
    // Typed over a keyed button, the words are the key's: writing them onto the element would change
    // nothing the game shows, and the canvas would go on drawing the key's text over them.
    const key = docEl ? designTimeKeyOf(getButtonProps(docEl).localizationKey) : null;
    if (key && writeDesignTimeLocalizationKeySourceText(key, nextLabel)) {
        return;
    }
    // Typed over a key the project does not have - drawn as its name - the words become the button's
    // own and the key goes: what was typed is what shows.
    const dangling = docEl ? designTimeDanglingKeyOf(getButtonProps(docEl).localizationKey) : null;
    documentService.updateElementProps(
        elementId,
        {
            ...(docEl ? buttonLabelPatch(docEl, nextLabel) : { label: nextLabel }),
            ...(dangling ? { localizationKey: undefined } : {}),
        },
    );
}

export function ButtonRenderer(props: WidgetRendererProps) {
    const { element, document: uiDocument, children, surface, hostAdapter, useAppearanceInspectorPreview } = props;
    const editHost = resolveInlineTextEditHost(hostAdapter);
    const stateService = editHost?.stateService ?? null;
    const documentService = editHost?.documentService ?? null;
    const initialLabel = designTimeLabelOf(element);
    const [interactionOverride, setInteractionOverride] = useState(() => stateService?.getInteractionOverride() ?? null);
    const [draftLabel, setDraftLabel] = useState(initialLabel);
    const draftRef = useRef(initialLabel);
    const skipBlurCommitRef = useRef(false);
    const skipOverrideCommitRef = useRef(false);

    useEffect(() => {
        if (!stateService || !documentService) {
            return undefined;
        }
        return stateService.on("interactionOverrideChanged", payload => {
            const { previous, next } = payload;
            setInteractionOverride(next);

            const wasHere =
                previous?.kind === "textEdit" &&
                previous.surfaceId === surface.id &&
                previous.elementId === element.id;
            const isHere =
                next?.kind === "textEdit" &&
                next.surfaceId === surface.id &&
                next.elementId === element.id;

            if (wasHere || isHere || next?.kind === "textEdit") {
                debugUIDoubleClick("ButtonRenderer override", {
                    elementId: element.id,
                    surfaceId: surface.id,
                    wasHere,
                    isHere,
                    previous,
                    next,
                });
            }

            if (isHere && !wasHere) {
                const docEl = documentService.getDocument().elements[element.id];
                const nextDraft = docEl ? designTimeLabelOf(docEl) : "";
                draftRef.current = nextDraft;
                setDraftLabel(nextDraft);
            }

            if (wasHere && !isHere) {
                if (skipBlurCommitRef.current) {
                    skipBlurCommitRef.current = false;
                } else if (skipOverrideCommitRef.current) {
                    skipOverrideCommitRef.current = false;
                } else {
                    setDraftLabel(draftRef.current);
                    commitButtonLabelEditValue(documentService, element.id, draftRef.current);
                }
            }
        });
    }, [stateService, documentService, element.id, surface.id]);

    const isEditing =
        interactionOverride?.kind === "textEdit" &&
        interactionOverride.surfaceId === surface.id &&
        interactionOverride.elementId === element.id;

    useEffect(() => {
        debugUIDoubleClick("ButtonRenderer editing state", {
            elementId: element.id,
            surfaceId: surface.id,
            isEditing,
            interactionOverride,
        });
    }, [element.id, interactionOverride, isEditing, surface.id]);

    const handleStartInlineTextEdit = useCallback(
        (e: MouseEvent<HTMLDivElement>) => {
            if (!stateService || isEditing) {
                return;
            }
            if (consumeSuppressNextCanvasWidgetDoubleClick()) {
                debugUIDoubleClick("ButtonRenderer suppressed hierarchy drill doubleclick", {
                    elementId: element.id,
                    surfaceId: surface.id,
                });
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            const selection = stateService.getSelection();
            const selectionData = isUIElementSelection(selection) ? selection.data : null;
            const selectedSingleElementId = getSingleSelectedElementId(selectionData, surface.id);
            if (selectedSingleElementId !== element.id) {
                debugUIDoubleClick("ButtonRenderer ignored unfocused doubleclick", {
                    elementId: element.id,
                    surfaceId: surface.id,
                    selectedSingleElementId,
                });
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            if (editHost) {
                beginOrExplainInlineTextEdit(editHost, surface.id, element.id);
            }
        },
        [editHost, element.id, isEditing, stateService, surface.id],
    );

    useLayoutEffect(() => {
        if (isEditing) {
            return;
        }
        const nextDraft = designTimeLabelOf(element);
        draftRef.current = nextDraft;
        setDraftLabel(nextDraft);
    }, [element, isEditing]);

    const enteredState = useEnteredElementState(element.id, useAppearanceInspectorPreview === true);
    const p = getButtonProps(element);
    const interactionDisabled = Boolean(p.interactionDisabled);
    const runtimeState = useWidgetRuntimeElementState(element.id, interactionDisabled);
    const listScopedVariantId =
        typeof (element.extra as UIListElementExtra | undefined)?.runtimeVariantOverrideId === "string"
            ? (element.extra as UIListElementExtra).runtimeVariantOverrideId
            : null;
    const resolveCtx = {
        variantOverrideId: variantOverrideIdFor(enteredState, listScopedVariantId, runtimeState.variantOverrideId),
        signals: runtimeState.signals,
    };
    const v = resolveButtonVisualProps(element, p.appearance ?? undefined, resolveCtx);
    const appearanceTransitions = resolveButtonAppearanceTransitions(p.appearance ?? undefined, resolveCtx);
    const rl = buttonResolvedVisualToRectangleLike(v);
    const rt = hostAdapter.blueprintRuntime;
    const canDispatchClick = Boolean(rt && !interactionDisabled);
    const resolvedCursor = resolveButtonCursor(v.cursor, interactionDisabled, canDispatchClick);
    // A button's chrome normally fills its wrapper as an absolute box. Under Hug the wrapper has no
    // authored size for that box to fill, so the chrome has to return to normal flow and let the
    // label and padding give fit-content something real to measure.
    const hugsContent =
        getEffectiveElementSizing(uiDocument, element, "width") === "hug"
        || getEffectiveElementSizing(uiDocument, element, "height") === "hug";
    const dispatchClick =
        canDispatchClick && !isEditing
            ? () => {
                  // A key press standing in for a click, so it is the click of this drawing - the
                  // row it is in and the placement it belongs to - exactly as a pointer's would be.
                  void props.dispatchEvent?.("mouseClick", {
                      x: Math.abs(element.layout.width) / 2,
                      y: Math.abs(element.layout.height) / 2,
                  });
              }
            : undefined;

    /** Padded shell: stretch children so label column can fill width/height. */
    const paddedShell: CSSProperties = {
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        minHeight: 0,
    };

    const legacyChildrenCenter: CSSProperties = {
        flex: 1,
        minHeight: 0,
        width: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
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

    const onKeyDown = dispatchClick
        ? (e: KeyboardEvent<HTMLDivElement>) => {
              if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  dispatchClick();
              }
          }
        : undefined;
    const blueprintEventRootProps = {
        [BLUEPRINT_EVENTS_DISABLED_ATTR]: interactionDisabled || isEditing ? "true" : undefined,
    } as Record<string, string | undefined>;

    // Localized display label. At design time the source language's: the button's own label, or its
    // key's when it is read from one - the canvas shows what the game shows.
    const displayLabel = useLocalizedWidgetText({
        site: BUTTON_SITE,
        elementId: element.id,
        sourceText: p.label,
        localizationKey: p.localizationKey,
        origin: uiTextRuntimeOriginOf(element),
        unitId: uiTextRuntimeUnitOf(element),
    });
    useRecordDrawnBoundWords(element.id, displayLabel, uiTextRuntimeOriginOf(element) === "bound");
    const showLabel = displayLabel.trim().length > 0;

    // The label's marks, on the one rule a text label's follow: runs are drawn only while they still
    // spell what is on screen. A translation, a label driven by a value blueprint or by a list row's
    // field, and one a blueprint set at runtime all arrive here as a different string, and each falls
    // back to the plain label rather than to words the button no longer holds.
    const labelRuns = resolveUITextRuns(displayLabel, p.rich);
    const labelRunWords = useTextRunWords(labelRuns);
    const hasChildNodes = children != null && Children.count(children) > 0;

    // Read off the resolved visuals, not the flat props: the label's type is variant material now,
    // so a hovered or selected state may say something different about it than the element does.
    // The colour can be a brand link, so it is read before it is painted - passing the stored
    // string in as `hex` would leave `normalizeHex` to reject it and paint white.
    const color = colorValueToCss(parseColorValue(v.color, { hex: "#FFFFFF", alpha: 1 }));
    const { cssFamily: editorFontFamily } = useEditorFontFamily(v.fontAssetId);
    const labelTextShadow = effectTextShadowStoredToCss(v.effects.effectTextShadow);
    const labelTypography: CSSProperties = {
        margin: 0,
        width: "100%",
        boxSizing: "border-box",
        fontSize: v.fontSize,
        fontWeight: v.fontWeight,
        color,
        // Alignment and wrapping are not variant material - see `ButtonAppearancePropertyKey`.
        textAlign: p.textAlign,
        lineHeight: v.lineHeight,
        ...lineWrapCss(p.textWrapMode),
        overflow: labelTextShadow ? "visible" : "hidden",
        ...(labelTextShadow ? { textShadow: labelTextShadow } : {}),
        ...(editorFontFamily ? { fontFamily: editorFontFamily } : {}),
    };

    // The label's type tweens the way its shadow already did, and on the same terms: a key animates
    // only where the variant declares a transition for it, so a state change with none stays
    // instant. Weight and font asset are absent on purpose - neither has anything to tween through.
    const LABEL_MOTION_KEYS = [
        { appearance: "color", css: "color", value: () => color },
        { appearance: "fontSize", css: "fontSize", value: () => `${v.fontSize}px` },
        { appearance: "lineHeight", css: "lineHeight", value: () => String(v.lineHeight) },
        { appearance: "effectTextShadow", css: "textShadow", value: () => labelTextShadow || "none" },
    ] as const;
    const labelTextAnimate: Record<string, string> = {};
    const labelTextTransition: Record<string, unknown> = {};
    for (const key of LABEL_MOTION_KEYS) {
        const transition = firstTransitionForKeys(appearanceTransitions, [key.appearance]);
        if (!transition) {
            continue;
        }
        labelTextAnimate[key.css] = key.value();
        labelTextTransition[key.css] = toRuntimeMotionTransition(transition);
    }
    const labelTextMotionActive = Object.keys(labelTextTransition).length > 0;

    const labelColumnStyle: CSSProperties = {
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        width: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: textVerticalAlignToJustifyContent(p.textVerticalAlign),
        alignItems: "stretch",
    };

    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const editOpenedAtRef = useRef(0);

    const commitLabelAndClose = useCallback(
        (nextLabel: string) => {
            if (!stateService || !documentService) {
                return;
            }
            draftRef.current = nextLabel;
            setDraftLabel(nextLabel);
            commitButtonLabelEditValue(documentService, element.id, nextLabel);
            skipOverrideCommitRef.current = true;
            stateService.setInteractionOverride(null);
        },
        [documentService, element.id, stateService],
    );

    useEffect(() => {
        if (!isEditing) {
            editOpenedAtRef.current = 0;
            return;
        }
        editOpenedAtRef.current = performance.now();
        const el = textareaRef.current;
        if (!el) {
            debugUIDoubleClick("ButtonRenderer textarea missing", {
                elementId: element.id,
                surfaceId: surface.id,
            });
            return;
        }
        debugUIDoubleClick("ButtonRenderer textarea focus", {
            elementId: element.id,
            surfaceId: surface.id,
        });
        el.focus();
        // The caret at the end of the text, not the whole text selected: the first key typed used
        // to replace everything.
        el.setSelectionRange(el.value.length, el.value.length);
    }, [isEditing]);

    const handleTextareaChange = useCallback((e: ChangeEvent<HTMLTextAreaElement>) => {
        const nextLabel = e.currentTarget.value;
        draftRef.current = nextLabel;
        setDraftLabel(nextLabel);
    }, []);

    const handleTextareaKeyDown = useCallback(
        (e: KeyboardEvent<HTMLTextAreaElement>) => {
            if (isImeKeyEvent(e)) {
                return;
            }
            // Escape and Cmd/Ctrl+Enter both finish editing and keep what was typed, as in a design
            // tool. Escape used to throw the typing away, so a habit carried over from Figma lost
            // work. Undo takes an edit back.
            if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
                e.preventDefault();
                // Not on to the canvas, whose Escape would then also move the selection up a level.
                e.stopPropagation();
                debugUIDoubleClick("ButtonRenderer escape close", {
                    elementId: element.id,
                    surfaceId: surface.id,
                });
                // Leaving the field is the commit path a click elsewhere takes (`handleTextareaBlur`).
                e.currentTarget.blur();
            }
        },
        [element.id, stateService, surface.id],
    );

    const handleTextareaBlur = useCallback(
        (e: FocusEvent<HTMLTextAreaElement>) => {
            if (skipBlurCommitRef.current) {
                skipBlurCommitRef.current = false;
                return;
            }
            const openedMsAgo = editOpenedAtRef.current > 0 ? performance.now() - editOpenedAtRef.current : Infinity;
            const relatedTarget = e.relatedTarget instanceof Element ? e.relatedTarget : null;
            const relatedElementNode = relatedTarget?.closest("[data-ui-element-id]") as HTMLElement | null;
            const relatedInsideSameElement = relatedElementNode?.dataset.uiElementId === element.id;
            const relatedIsEditable = Boolean(relatedTarget?.closest("textarea, input, [contenteditable='true']"));
            const isOpeningBlur = openedMsAgo < OPENING_BLUR_GRACE_MS;
            const shouldKeepEditing = isOpeningBlur || (relatedIsEditable && relatedInsideSameElement);

            if (shouldKeepEditing) {
                debugUIDoubleClick("ButtonRenderer ignored transient blur", {
                    elementId: element.id,
                    surfaceId: surface.id,
                    openedMsAgo,
                    isOpeningBlur,
                    relatedIsEditable,
                    relatedInsideSameElement,
                    relatedTarget: describeDoubleClickTarget(relatedTarget),
                });
                if (!relatedInsideSameElement) {
                    requestAnimationFrame(() => {
                        const el = textareaRef.current;
                        if (!el) {
                            return;
                        }
                        el.focus();
                    });
                }
                return;
            }
            draftRef.current = e.currentTarget.value;
            debugUIDoubleClick("ButtonRenderer blur commit", {
                elementId: element.id,
                surfaceId: surface.id,
                openedMsAgo,
                relatedTarget: describeDoubleClickTarget(relatedTarget),
            });
            commitLabelAndClose(e.currentTarget.value);
        },
        [commitLabelAndClose, element.id, surface.id],
    );

    // A button's label is always set horizontally: it has no writing-mode props of its own.
    const labelRunsBody = (words: NonNullable<typeof labelRunWords>) => (
        <TextRunsBody
            words={words}
            writingMode="horizontal-tb"
            textOrientation="mixed"
            tateChuYoko={false}
            tateChuYokoMaxLength={0}
            textWrapMode={p.textWrapMode}
            fontWeightBold={v.fontWeight === "normal" ? "bold" : 700}
        />
    );

    const labelBlock =
        showLabel || isEditing ? (
            <div style={labelColumnStyle}>
                {isEditing ? (
                    <textarea
                        ref={textareaRef}
                        value={draftLabel}
                        style={{
                            ...labelTypography,
                            flex: 1,
                            minHeight: 0,
                            resize: "none",
                            background: "transparent",
                            border: "none",
                            outline: "none",
                            ...(p.textWrapMode === "nowrap" ? { overflowX: "auto", overflowY: "hidden" } : {}),
                            ...(!editorFontFamily ? { fontFamily: "inherit" } : {}),
                        }}
                        onChange={handleTextareaChange}
                        onBlur={handleTextareaBlur}
                        onKeyDown={handleTextareaKeyDown}
                        onClick={e => e.stopPropagation()}
                        onMouseDown={e => e.stopPropagation()}
                    />
                ) : labelRunWords ? (
                    // A marked label is a `div` holding the engine's words, the way a marked text
                    // label is; a plain one stays the paragraph below, untouched, so a button that
                    // carries no marks is drawn exactly as it was before buttons could carry any.
                    // The words inherit the label's size, colour, weight and family from this box,
                    // which is what keeps a hovered state's colour and its tween reaching them.
                    labelTextMotionActive ? (
                        <motion.div
                            style={{ ...labelTypography, flexShrink: 0 }}
                            initial={false}
                            animate={labelTextAnimate}
                            transition={labelTextTransition}
                        >
                            {labelRunsBody(labelRunWords)}
                        </motion.div>
                    ) : (
                        <div style={{ ...labelTypography, flexShrink: 0 }}>{labelRunsBody(labelRunWords)}</div>
                    )
                ) : labelTextMotionActive ? (
                    <motion.p
                        style={{ ...labelTypography, flexShrink: 0 }}
                        initial={false}
                        animate={labelTextAnimate}
                        transition={labelTextTransition}
                    >
                        {displayLabel}
                    </motion.p>
                ) : (
                    <p style={{ ...labelTypography, flexShrink: 0 }}>{displayLabel}</p>
                )}
            </div>
        ) : null;

    const innerContent =
        showLabel || isEditing ? (
            <div
                style={{
                    flex: 1,
                    minHeight: 0,
                    width: "100%",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "stretch",
                }}
            >
                {labelBlock}
                {hasChildNodes ? (
                    <div style={{ flexShrink: 0, minWidth: 0, display: "flex", justifyContent: "center", width: "100%" }}>
                        {children}
                    </div>
                ) : null}
            </div>
        ) : (
            <div style={legacyChildrenCenter}>{children}</div>
        );

    return (
        <RectangleChromeRenderer
            {...props}
            rectangleLike={rl}
            clipContent={v.clipContent}
            appearanceTransitions={appearanceTransitions}
            rootOpacityFactor={interactionDisabled ? 0.45 : 1}
            extraRootStyle={{
                ...(hugsContent ? { position: "relative", inset: "auto" } : { position: "absolute", inset: 0 }),
                cursor: resolvedCursor,
            }}
            extraRootProps={{
                ...blueprintEventRootProps,
                role: canDispatchClick ? ("button" as const) : ("presentation" as const),
                tabIndex: canDispatchClick ? 0 : undefined,
                onKeyDown,
                onDoubleClick: handleStartInlineTextEdit,
            }}
        >
            {paddingMotionActive ? (
                <motion.div style={paddedShell} animate={innerAnimate} transition={innerTransition}>
                    {innerContent}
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
                    {innerContent}
                </div>
            )}
        </RectangleChromeRenderer>
    );
}
