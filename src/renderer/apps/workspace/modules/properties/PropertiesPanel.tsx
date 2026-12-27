import { AgentEditorLockClamp } from "../agent/AgentEditorLockClamp";
import { createMultiElementDocumentService } from "./multiElementDocumentService";
import { SelectionTouchProvider } from "./framework/selectionValue";
import { createSelectionTouch } from "./selectionWrite";
import { describeElementSubject } from "./elementSubject";
import { useSubjectScroll } from "./useSubjectScroll";
import { startTransition, useDeferredValue, useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
    Droplets,
    LayoutTemplate,
    Monitor,
    MonitorOff,
    Link,
    Move,
    RotateCw,
} from "lucide-react";
import { PanelComponentProps } from "../types";
import { useTranslation } from "@/lib/i18n";
import type { Translator } from "@shared/i18n";
import { useWorkspace } from "../../context";
import { Services } from "@/lib/workspace/services/services";
import { UIService } from "@/lib/workspace/services/core/UIService";
import { AssetsService } from "@/lib/workspace/services/core/AssetsService";
import { ServiceAssetsService } from "@/lib/workspace/services/core/ServiceAssetsService";
import { StoryService } from "@/lib/workspace/services/story/StoryService";
import { Asset } from "@/lib/workspace/services/assets/types";
import { Character } from "@/lib/workspace/services/character/Character";
import { PropertyEditor } from "./framework";
import { useAssetInspectorMetadata } from "./useAssetInspectorMetadata";
import { InspectorWritesProvider } from "./framework/fields/inspectorWrites";
import { interfaceDocumentFreezeScope } from "../ui-editor/uiFreezeScope";
import { characterDocumentFreezeScope } from "../characters/characterFreezeScope";
import { assetLibraryFreezeScope } from "../assets/assetFreezeScopes";
import { EnhancedInput } from "@/lib/components/inputs/EnhancedInput";
import { NumericDraftEnhancedInput } from "@/lib/components/inputs/NumericDraftEnhancedInput";
import { Button } from "@/lib/components/elements";
import { controlButtonClass } from "@/lib/ui-editor/widget-modules/shared/chrome/constants";
import {
    getAssetPropertySchema,
    AssetEditorContext,
    characterPropertySchema,
    CharacterEditorContext,
    scenePropertySchema,
    getSurfaceKindNoun,
    type SceneEditorContext,
} from "./schemas";
import type { UIElementSelection } from "@shared/types/ui-editor/selection";
import {
    isLinkedUIComponentElement,
    isUIElementFlowLayoutChild,
    type UIDocument,
    type UIElement,
    type UILayoutSizing,
} from "@shared/types/ui-editor/document";
import { assertSelectionHandled } from "@/lib/workspace/services/ui/UIStore";
import type { SelectionState } from "@/lib/workspace/services/ui/UIStore";
import {
    COMPARISON_ELEMENT_SELECTION_TYPE,
    type ComparisonElementSelection,
} from "@/lib/vcs/compare/comparisonSelection";
import { createReadOnlyDocumentService } from "@/lib/vcs/compare/readOnlyDocumentService";
import { ReadOnlyInspection } from "@/apps/workspace/components/ui/readOnlyInspection";
import {
    collectComparisonFieldMarks,
    ComparisonFieldMarksProvider,
    describeComparisonValue,
} from "./framework/fields/comparisonFieldMarks";
import { createPropertyEditorSchema, defineField } from "./framework";
import { createListItemFieldBindingField } from "@/lib/ui-editor/widget-modules/shared/blueprint/BlueprintValueField";
import { LayoutSizingControl } from "@/lib/ui-editor/layout/LayoutSizingControl";
import { measureAutoLayoutChildBox, measureAutoLayoutElementSize } from "@/lib/ui-editor/layout/autoLayoutDom";
import {
    getAutoLayoutParentContext,
    getAutoLayoutSizingSelection,
    getEffectiveElementSizing,
    normalizeUILayoutPositioning,
} from "@/lib/ui-editor/layout/autoLayout";

/**
 * Bind whether this element shows to a field of the row it is drawn in.
 *
 * Module-level so the field renderer keeps a stable component identity across schema rebuilds, the
 * same reason the widget inspectors declare theirs outside their factories.
 */
const LayoutVisibleListItemFieldBinding = createListItemFieldBindingField({
    propPath: "layout.visible",
    valueType: "boolean",
    // Its own name, because a widget in a row can carry two field pickers - one for what it shows
    // and one for whether it shows at all - and two controls reading "Field" is two questions with
    // one label.
    labelKey: "struct.field.visiblePicker",
});
import type {
    CustomFieldProps,
    FieldDefinition,
    IconButtonSelection,
    InlineRowItemContext,
    InputGroupTrailingContext,
    PropertyEditorSchema,
} from "./framework/types";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import type { WorkspaceContext } from "@/lib/workspace/services/services";
import { UIGraphService } from "@/lib/workspace/services/ui-editor/UIGraphService";
import { getElementInspector } from "../ui-editor/inspector/registry";
import { guardInspectorDataForPluginWidget } from "@/lib/plugins/pluginWidgetGuard";
import { withLiveDocumentService } from "@/lib/plugins/pluginWidgetHostData";
import type { UIInspectorData } from "../ui-editor/inspector/registry";
import { canAutoLayoutSelection, uiEditorAutoLayoutSelection } from "@/lib/ui-editor/commands/uiEditorAutoLayout";
import { useUIDocumentRevision } from "@/lib/ui-editor/hooks/useUIDocumentRevision";
import { collectSurfaceDiagnostics } from "@/lib/ui-editor/diagnostics/collectSurfaceDiagnostics";
import { useAssetLibraryRevision } from "@/lib/workspace/hooks/useAssetLibraryRevision";
import { pairLayoutDimensionsForLock } from "@/lib/ui-editor/layout/aspectRatioLock";
import { getElementSurfaceTopLeft } from "@/lib/ui-editor/layout/elementSurfaceGeometry";
import { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";
import {
    commitStateAwareLayoutPatches,
    currentStateOffset,
} from "@/lib/ui-editor/widget-modules/shared/appearance/stateGeometry";
import { useEditorEnteredState } from "@/lib/ui-editor/hooks/useEnteredElementState";
import { stateScopedMoveTarget } from "@/lib/ui-editor/widget-modules/shared/appearance/stateHost";
import { StatePositionMotionButton } from "@/lib/ui-editor/widget-modules/shared/appearance/StatePositionMotionButton";
import { widgetModuleRegistry } from "@/lib/ui-editor/widget-modules/registryInstance";
import {
    createComponentDocumentServiceAdapter,
    parseComponentEditorSurfaceId,
} from "@/apps/workspace/modules/ui-editor/editors/componentEditorAdapter";
import { isComponentEditorRootElement } from "@/lib/ui-editor/componentEditorRoot";
import { ElementStateBar } from "@/lib/ui-editor/widget-modules/shared/appearance/ElementStateBar";
import { createElementNavigationField } from "./fields/elementNavigationFields";
import { ElementAnimationField } from "@/lib/ui-editor/widget-modules/shared/page-animation/ElementAnimationField";
import { InteractionSoundField } from "@/lib/ui-editor/widget-modules/shared/sound/InteractionSoundField";
import { hasUIInteractionSounds, uiElementTypeTakesInteractionSounds } from "@shared/types/ui-editor/interactionSounds";
import { ComponentParamsEditor, LinkedComponentParamsField } from "./ComponentParamsEditor";
import { LinkedComponentInfoField } from "./LinkedComponentInfoField";
import { AssetSetInspector } from "./AssetSetInspector";
import { AssetSetService } from "@/lib/workspace/services/assets/AssetSetService";
import type { AssetSet, AssetSetCandidate } from "@shared/types/assetSet";
import { readAssetTag } from "@shared/types/assetSetLabels";
import { useAssetSetNaming } from "../assets/state/useAssetSetNaming";
import { StoryMotionKeyframeProperties } from "../story-motion/StoryMotionKeyframeProperties";
import { StoryMotionAssetProperties } from "../story-motion/StoryMotionAssetProperties";
import {
    STORY_MOTION_ASSET_SELECTION_TYPE,
    STORY_MOTION_KEYFRAME_SELECTION_TYPE,
    type StoryMotionAssetSelection,
    type StoryMotionKeyframeSelection,
} from "../story-motion/storyMotionTypes";
import { EditedAsset } from "../../components/ui/editedAsset";
import { ActionInspector } from "../story/scene-editor/StorySceneActionInspector";
import { useStoryInspectorState } from "../story/scene-editor/storyInspectorBridge";
import {
    STORY_BLOCK_SELECTION_TYPE,
    type StoryBlockSelection,
} from "../story/scene-editor/storySelection";
import { storyScenePropertySchema, type StorySceneEditorContext } from "./schemas";

/** Translator function, threaded into module-scope schema builders (they run outside React). */
type TranslateFn = Translator["t"];

/**
 * The multi-selection action in the properties panel. The schema only adds this field when more
 * than one element is selected; the command itself decides whether that selection can be wrapped or
 * converted and always runs through the same undo step as the context-menu action and Shift+A.
 */
function MultiSelectionAutoLayoutField({
    data,
    disabled = false,
    readOnly = false,
}: CustomFieldProps<UIInspectorData>) {
    const { t } = useTranslation();
    // A plugin widget's inspector data carries a narrowed document service for the plugin's own
    // fields. This is a host action that groups elements, so it reads the live service behind it.
    const liveData = withLiveDocumentService(data);
    const document = liveData.documentService.getDocument();
    const elements = data.elements
        .map(element => document.elements[element.id])
        .filter((element): element is UIElement => Boolean(element));
    const surfaceId = data.surfaceId;
    const primaryId = document.elements[data.element.id]?.id ?? elements[0]?.id;
    const selection: UIElementSelection | null =
        surfaceId && primaryId && elements.length > 1
            ? {
                  editor: "ui",
                  surfaceId,
                  elementIds: elements.map(element => element.id),
                  primaryId,
              }
            : null;
    const canApply =
        surfaceId !== undefined &&
        selection !== null &&
        canAutoLayoutSelection(document, surfaceId, selection);
    const locked = disabled || readOnly;

    return (
        <Button
            type="button"
            variant="secondary"
            fullWidth
            disabled={locked || !canApply}
            onClick={() => {
                if (!selection || !surfaceId || locked || !canApply) {
                    return;
                }
                uiEditorAutoLayoutSelection(
                    liveData.documentService,
                    UIEditorStateService.getInstance(),
                    surfaceId,
                    selection,
                );
            }}
        >
            <LayoutTemplate className="h-4 w-4" aria-hidden />
            {t("uiEditor.contextMenu.addAutoLayout")}
        </Button>
    );
}

export function createLayoutInspectorSchema(
    elements: UIElement[],
    documentService: UIDocumentService,
    t: TranslateFn,
    surfaceId?: string,
    options: { linkedOnly?: boolean } = {},
): PropertyEditorSchema<UIInspectorData> {
    const primaryId = elements.map(element => element.id).join("-");
    const linkedOnly = options.linkedOnly === true;
    /**
     * One edit for every selected element, one undo step for all of them. Writing them one by one
     * gave each element its own step, so undoing a width typed for three elements put back one.
     */
    const inOneStep = (apply: () => void) => {
        if (elements.length > 1 && surfaceId) {
            documentService.runSurfaceHistoryTransaction(surfaceId, apply);
        } else {
            apply();
        }
    };
    const applyLayoutPatch = (patch: Partial<UIElement["layout"]>) => {
        inOneStep(() => {
            elements.forEach(element => {
                documentService.updateElementLayout(element.id, patch);
            });
        });
    };
    /**
     * What a field shows for the selection: the value, when every selected element has the same one,
     * and nothing (with "Mixed" as the placeholder) when they differ. Showing the first element's
     * figure as though it were everyone's invited typing over values the author could not see.
     */
    const sharedDisplay = (read: (element: UIElement) => number | undefined, fallback: number): string => {
        const values = elements.map(element => {
            const value = read(element);
            return Number.isFinite(value) ? (value as number) : fallback;
        });
        if (values.length === 0) {
            return String(fallback);
        }
        return values.every(value => value === values[0]) ? String(values[0]) : "";
    };
    const mixedPlaceholder = t("properties.layout.mixed");

    const toNumber = (value: string | number) => {
        const next = Number(value);
        return Number.isFinite(next) ? next : null;
    };

    const updateDimension = (key: "width" | "height", value: string | number) => {
        const next = toNumber(value);
        if (next === null) {
            return;
        }
        inOneStep(() => {
            elements.forEach(element => {
                const patch: Partial<UIElement["layout"]> = {
                    ...pairLayoutDimensionsForLock(element.layout, key, next),
                    // Typing a size is an explicit fixed-size edit. Without clearing Hug/Fill here
                    // the number would land in the fallback field and the rendered box would not move.
                    [key === "width" ? "widthSizing" : "heightSizing"]: "fixed",
                };
                if (patch.width !== undefined && patch.height !== undefined) {
                    patch.widthSizing = "fixed";
                    patch.heightSizing = "fixed";
                }
                documentService.updateElementLayout(element.id, patch);
            });
        });
    };

    const updateSizing = (axis: "width" | "height", sizing: UILayoutSizing) => {
        inOneStep(() => {
            const document = documentService.getDocument();
            elements.forEach(element => {
                const current = document.elements[element.id] ?? element;
                const patch: Partial<UIElement["layout"]> = {
                    [axis === "width" ? "widthSizing" : "heightSizing"]: sizing,
                };
                // Freezing a resolved Hug/Fill box keeps the size the author sees instead of
                // snapping back to a stale fallback width from before the auto layout took over.
                if (sizing === "fixed" && getEffectiveElementSizing(document, current, axis) !== "fixed") {
                    const measured = measureAutoLayoutElementSize(current.id, surfaceId);
                    if (!measured) {
                        return;
                    }
                    patch[axis] = Math.round(measured[axis] * 100) / 100;
                }
                documentService.updateElementLayout(current.id, patch);
            });
        });
    };

    const updatePositioning = (positioning: "auto" | "absolute") => {
        inOneStep(() => {
            elements.forEach(element => {
                const document = documentService.getDocument();
                const current = document.elements[element.id] ?? element;
                if (!getAutoLayoutParentContext(document, current)) {
                    return;
                }
                const patch: Partial<UIElement["layout"]> = { positioning };
                if (positioning === "absolute") {
                    // The child stays inside this scroll frame, so its authored position is the
                    // content-space offset; the viewport keeps applying scroll on top of it.
                    const measured = current.parentId
                        ? measureAutoLayoutChildBox(current.parentId, current.id, surfaceId)
                        : null;
                    if (!measured) {
                        return;
                    }
                    patch.x = Math.round(measured.x * 100) / 100;
                    patch.y = Math.round(measured.y * 100) / 100;
                    for (const axis of ["width", "height"] as const) {
                        if (getEffectiveElementSizing(document, current, axis) === "fill") {
                            patch[axis === "width" ? "widthSizing" : "heightSizing"] = "fixed";
                            patch[axis] = Math.max(1, Math.round(measured[axis]));
                        }
                    }
                }
                documentService.updateElementLayout(element.id, patch);
            });
        });
    };

    const getPrimaryLayout = (data: UIInspectorData) => data.elements[0]?.layout;
    /**
     * Where the element sits on the surface right now, the state it is being shown in included.
     *
     * A part held away from where it rests reads that held position, because that is the one on
     * screen and the one a number typed here is meant to replace. Only the element's own state
     * offset is added: an ancestor being held somewhere moves this element with it, and the field
     * is about where this element sits inside its parent, not about what the parent is doing.
     */
    const readElementSurfaceTopLeft = (element: UIElement) => {
        const document = documentService.getDocument();
        if (!document.elements[element.id]) {
            return element.layout;
        }
        const base = getElementSurfaceTopLeft(document, element.id);
        const entered = UIEditorStateService.getInstance().getEnteredState();
        const offset = currentStateOffset(document, entered, element.id);
        return offset ? { x: base.x + offset.x, y: base.y + offset.y } : base;
    };
    const applySurfacePositionPatch = (axis: "x" | "y", surfaceValue: number) => {
        const document = documentService.getDocument();
        const patches: Record<string, Partial<UIElement["layout"]>> = {};
        elements.forEach(element => {
            const current = document.elements[element.id] ?? element;
            const parentTopLeft =
                current.parentId && document.elements[current.parentId]
                    ? getElementSurfaceTopLeft(document, current.parentId)
                    : { x: 0, y: 0 };
            const size = axis === "x" ? current.layout.width : current.layout.height;
            patches[element.id] = {
                [axis]: surfaceValue - parentTopLeft[axis] - Math.min(0, size),
            };
        });
        // A number typed while a state is entered says where the element sits *in that state*, the
        // same thing dragging it there says.
        commitStateAwareLayoutPatches(
            documentService,
            UIEditorStateService.getInstance().getEnteredState(),
            patches,
            surfaceId ?? null,
        );
    };

    const sizingLabels: Record<UILayoutSizing, string> = {
        fixed: t("properties.layout.fixed"),
        hug: t("properties.layout.hug"),
        fill: t("properties.layout.fill"),
    };

    /** Fixed axes show their authored size; Hug/Fill show the size the canvas actually resolved. */
    const renderedSizeDisplay = (axis: "width" | "height"): string => {
        const document = documentService.getDocument();
        return sharedDisplay(element => {
            const current = document.elements[element.id] ?? element;
            if (getEffectiveElementSizing(document, current, axis) === "fixed") {
                return current.layout[axis];
            }
            return measureAutoLayoutElementSize(current.id, surfaceId)?.[axis] ?? current.layout[axis];
        }, 0);
    };

    const createDefaultSizeField = (): FieldDefinition<UIInspectorData> => {
        const items = [
            {
                id: "layout.width",
                className: "min-w-0 flex-1 basis-0",
                render: ({ data, onSaving }: InlineRowItemContext<UIInspectorData>) => {
                    const currentElements = data.elements.length > 0 ? data.elements : elements;
                    const sizing = getAutoLayoutSizingSelection(
                        documentService.getDocument(),
                        currentElements,
                        "width",
                    );
                    return (
                        <LayoutSizingControl
                            axisIcon={<span className="w-4 text-center text-2xs text-fg-muted">W</span>}
                            committedDisplay={renderedSizeDisplay("width")}
                            placeholder={mixedPlaceholder}
                            draftResetKey={`${primaryId}-w`}
                            ariaLabel={t("properties.layout.width")}
                            sizing={sizing.value}
                            sizingOptions={sizing.options}
                            sizingLabels={sizingLabels}
                            onSizingChange={mode => {
                                onSaving(true);
                                try {
                                    updateSizing("width", mode);
                                } finally {
                                    onSaving(false);
                                }
                            }}
                            onValueCommit={value => {
                                onSaving(true);
                                try {
                                    updateDimension("width", value);
                                } finally {
                                    onSaving(false);
                                }
                            }}
                        />
                    );
                },
            },
            {
                id: "layout.height",
                className: "min-w-0 flex-1 basis-0",
                render: ({ data, onSaving }: InlineRowItemContext<UIInspectorData>) => {
                    const currentElements = data.elements.length > 0 ? data.elements : elements;
                    const sizing = getAutoLayoutSizingSelection(
                        documentService.getDocument(),
                        currentElements,
                        "height",
                    );
                    return (
                        <LayoutSizingControl
                            axisIcon={<span className="w-4 text-center text-2xs text-fg-muted">H</span>}
                            committedDisplay={renderedSizeDisplay("height")}
                            placeholder={mixedPlaceholder}
                            draftResetKey={`${primaryId}-h`}
                            ariaLabel={t("properties.layout.height")}
                            sizing={sizing.value}
                            sizingOptions={sizing.options}
                            sizingLabels={sizingLabels}
                            onSizingChange={mode => {
                                onSaving(true);
                                try {
                                    updateSizing("height", mode);
                                } finally {
                                    onSaving(false);
                                }
                            }}
                            onValueCommit={value => {
                                onSaving(true);
                                try {
                                    updateDimension("height", value);
                                } finally {
                                    onSaving(false);
                                }
                            }}
                        />
                    );
                },
            },
        ];
        if (!linkedOnly) {
            items.push({
                id: "layout.aspectLock",
                className: "flex-shrink-0",
                render: ({ data, onSaving }: InlineRowItemContext<UIInspectorData>) => {
                    // Multi-select: all on when not every element is locked; all off when every element is locked.
                    const allLocked = elements.every(el => el.layout.lockAspectRatio === true);
                    const primaryLocked = getPrimaryLayout(data)?.lockAspectRatio === true;
                    const pressed = elements.length === 1 ? primaryLocked : allLocked;
                    const toggle = () => {
                        const nextLocked = !allLocked;
                        onSaving(true);
                        try {
                            applyLayoutPatch({ lockAspectRatio: nextLocked });
                        } finally {
                            onSaving(false);
                        }
                    };
                    return (
                        <button
                            type="button"
                            onClick={toggle}
                            aria-pressed={pressed}
                            aria-label={pressed ? t("properties.layout.unlockAspect") : t("properties.layout.lockAspect")}
                            data-tip={pressed ? t("properties.layout.unlockAspect") : t("properties.layout.lockAspect")}
                            className={controlButtonClass(pressed)}
                        >
                            <Link className="w-4 h-4" />
                        </button>
                    );
                },
            });
        }
        return defineField<UIInspectorData, any>({
            id: "layout.size",
            type: "inlineRow",
            label: t("properties.layout.size"),
            gap: 8,
            wrap: false,
            items,
            order: 1,
        });
    };

    const createSizeField = (): FieldDefinition<UIInspectorData> | null => {
        if (linkedOnly) {
            return createDefaultSizeField();
        }
        if (elements.length !== 1) {
            return createDefaultSizeField();
        }
        const element = elements[0]!;
        const mod = widgetModuleRegistry.get(element.type);
        const custom = mod?.createLayoutSizeField?.({
            element,
            documentService,
            surfaceId,
            primaryId,
        });
        return custom === undefined ? createDefaultSizeField() : custom;
    };

    const sizeField = createSizeField();
    // A component's root, in that component's editor, is the frame the canvas is drawn at: it sits at
    // the origin because a placement draws it from there, and the editor keeps no position for it.
    // Its size is the component's size and stays; a position row would take a number and show 0.
    const isComponentOrigin = elements.length === 1 && isComponentEditorRootElement(elements[0]);
    /**
     * Whether the row would take a number and do nothing: a child of a stack, a scroll container or
     * a list is placed by its parent, and the X and Y it stores are put back to zero on every write.
     * Inside an entered state the same row writes the state's offset instead, which a placed child
     * does carry, so there it stays. Hidden when any element in the selection is such a child,
     * because the row shows the first one's value and writes to all of them.
     */
    const positionIsPlacedByParent = (data: UIInspectorData): boolean => {
        const document = documentService.getDocument();
        const entered = UIEditorStateService.getInstance().getEnteredState();
        return data.elements.some(element => {
            const current = document.elements[element.id] ?? element;
            return isUIElementFlowLayoutChild(document, current) && !stateScopedMoveTarget(document, entered, element.id);
        });
    };
    const fields: FieldDefinition<UIInspectorData>[] = [
        defineField<UIInspectorData, any>({
            id: "layout.position",
            type: "inputGroup",
            label: t("properties.layout.position"),
            hidden: positionIsPlacedByParent,
            gap: 8,
            wrap: false,
            inputs: [
                {
                    id: "layout.x",
                    label: "X",
                    icon: <span className="w-4 text-center text-2xs text-fg-muted">X</span>,
                    type: "number",
                    precision: 2,
                    getValue: (data: UIInspectorData) => {
                        void data;
                        return sharedDisplay(element => readElementSurfaceTopLeft(element).x, 0);
                    },
                    placeholder: mixedPlaceholder,
                    setValue: (_data: UIInspectorData, raw: string) => {
                        const number = toNumber(raw);
                        if (number === null) {
                            return;
                        }
                        applySurfacePositionPatch("x", number);
                    },
                    selectAllOnFocus: true,
                },
                {
                    id: "layout.y",
                    label: "Y",
                    icon: <span className="w-4 text-center text-2xs text-fg-muted">Y</span>,
                    type: "number",
                    precision: 2,
                    getValue: (data: UIInspectorData) => {
                        void data;
                        return sharedDisplay(element => readElementSurfaceTopLeft(element).y, 0);
                    },
                    placeholder: mixedPlaceholder,
                    setValue: (_data: UIInspectorData, raw: string) => {
                        const number = toNumber(raw);
                        if (number === null) {
                            return;
                        }
                        applySurfacePositionPatch("y", number);
                    },
                    selectAllOnFocus: true,
                },
            ],
            // Inside a widget that declares states, X and Y say where this sits in the state on
            // screen - so how it gets there belongs on the same row. Elsewhere a position has no
            // states to move between and there is nothing to configure.
            trailing: ({ readOnly }: InputGroupTrailingContext<UIInspectorData>) => {
                if (elements.length !== 1) {
                    return null;
                }
                const element = elements[0];
                const document = documentService.getDocument();
                const scoped = stateScopedMoveTarget(
                    document,
                    UIEditorStateService.getInstance().getEnteredState(),
                    element.id,
                );
                if (!scoped) {
                    return null;
                }
                return (
                    <StatePositionMotionButton
                        element={document.elements[element.id] ?? element}
                        documentService={documentService}
                        shownVariantId={scoped.variantId}
                        readOnly={readOnly}
                        draftResetKey={`${primaryId}|${scoped.variantId}`}
                    />
                );
            },
            order: 0,
        }),
        defineField<UIInspectorData, any>({
            id: "layout.positioning",
            type: "iconButtonGroup",
            mode: "single",
            label: t("properties.layout.positioning"),
            tip: t("properties.layout.positioningTip"),
            showLabels: true,
            density: "compact",
            hidden: (data: UIInspectorData) => {
                const document = documentService.getDocument();
                return !data.elements.some(element =>
                    getAutoLayoutParentContext(document, document.elements[element.id] ?? element) != null,
                );
            },
            options: [
                {
                    id: "auto",
                    icon: <LayoutTemplate className="w-4 h-4" />,
                    label: t("properties.layout.positioningAuto"),
                },
                {
                    id: "absolute",
                    icon: <Move className="w-4 h-4" />,
                    label: t("properties.layout.positioningAbsolute"),
                },
            ],
            getValue: (data: UIInspectorData) => {
                const document = documentService.getDocument();
                const modes = data.elements
                    .map(element => document.elements[element.id] ?? element)
                    .filter(element => getAutoLayoutParentContext(document, element) != null)
                    .map(element => normalizeUILayoutPositioning(element.layout.positioning));
                if (modes.length === 0) {
                    return null;
                }
                return modes.every(mode => mode === modes[0]) ? modes[0] : null;
            },
            setValue: (_data: UIInspectorData, value: IconButtonSelection) => {
                if (value !== "auto" && value !== "absolute") {
                    return;
                }
                updatePositioning(value);
            },
            order: 0.5,
        }),
        defineField<UIInspectorData, any>({
            id: "layout.rotation",
            type: "inlineRow",
            label: t("properties.layout.rotation"),
            gap: 8,
            wrap: false,
            items: [
                {
                    id: "layout.rotationValue",
                    className: "flex-1 min-w-0",
                    render: ({ data, onSaving }: InlineRowItemContext<UIInspectorData>) => {
                        void data;
                        return (
                            <NumericDraftEnhancedInput
                                committedDisplay={sharedDisplay(element => element.layout.rotation, 0)}
                                placeholder={mixedPlaceholder}
                                draftResetKey={primaryId}
                                onFiniteNumber={value => {
                                    const clamped = Math.min(360, Math.max(-360, value));
                                    onSaving(true);
                                    try {
                                        applyLayoutPatch({ rotation: clamped });
                                    } finally {
                                        onSaving(false);
                                    }
                                }}
                                inputMode="numeric"
                                type="number"
                                min={-360}
                                max={360}
                                unit="°"
                                precision={2}
                                leftIcon={<RotateCw className="w-4 h-4 text-fg-muted" />}
                                className="w-full min-w-0"
                                selectAllOnFocus
                            />
                        );
                    },
                },
                {
                    id: "layout.rotationReset",
                    className: "flex-shrink-0",
                    render: ({ data, onSaving }: InlineRowItemContext<UIInspectorData>) => {
                        const layoutRotation = getPrimaryLayout(data)?.rotation;
                        const rotationValue = Number.isFinite(layoutRotation) ? layoutRotation! : 0;
                        const reset = () => {
                            if (!rotationValue) return;
                            onSaving(true);
                            try {
                                applyLayoutPatch({ rotation: 0 });
                            } finally {
                                onSaving(false);
                            }
                        };
                        return (
                            <button
                                type="button"
                                onClick={reset}
                                aria-label={t("properties.layout.resetRotation")}
                                disabled={rotationValue === 0}
                                className={controlButtonClass(rotationValue !== 0)}
                            >
                                <RotateCw className="w-4 h-4" />
                            </button>
                        );
                    },
                },
            ],
            order: 2,
        }),
    ].filter(field => !(isComponentOrigin && field.id === "layout.position"));

    if (!linkedOnly) {
        fields.push(defineField<UIInspectorData, any>({
            id: "layout.visibility",
            type: "inlineRow",
            label: t("properties.layout.opacity"),
            gap: 8,
            wrap: false,
            items: [
                {
                    id: "layout.opacity-inline",
                    className: "flex-1",
                    render: ({ data, onSaving }: InlineRowItemContext<UIInspectorData>) => {
                        void data;
                        const commitPercent = (number: number) => {
                            const clamped = Math.min(100, Math.max(0, number));
                            onSaving(true);
                            try {
                                applyLayoutPatch({ opacity: clamped / 100 });
                            } finally {
                                onSaving(false);
                            }
                        };

                        // A draft field like the size fields: a decimal can be typed (the `.` of
                        // `33.5` used to vanish on the redraw), and clearing the field no longer
                        // writes 0% and makes the element disappear while the author types.
                        return (
                            <NumericDraftEnhancedInput
                                committedDisplay={sharedDisplay(element => Math.round((element.layout.opacity ?? 1) * 10000) / 100, 100)}
                                placeholder={mixedPlaceholder}
                                draftResetKey={`${primaryId}-opacity`}
                                onFiniteNumber={commitPercent}
                                inputMode="decimal"
                                unit="%"
                                popoverWhenNarrow
                                popoverThreshold={124}
                                leftIcon={<Droplets className="w-4 h-4 text-fg-muted" />}
                                className="w-full min-w-0"
                                selectAllOnFocus
                                aria-label={t("properties.layout.opacity")}
                            />
                        );
                    },
                },
                {
                    id: "layout.visible-inline",
                    className: "flex-shrink-0",
                    render: ({ data, onSaving }: InlineRowItemContext<UIInspectorData>) => {
                        const layout = getPrimaryLayout(data);
                        const visible = layout?.visible ?? true;
                        const toggleVisibility = () => {
                            onSaving(true);
                            try {
                                applyLayoutPatch({ visible: !visible });
                            } finally {
                                onSaving(false);
                            }
                        };

                        return (
                            <button
                                type="button"
                                onClick={toggleVisibility}
                                className={controlButtonClass()}
                                aria-pressed={visible}
                                aria-label={visible ? t("properties.layout.hideInGame") : t("properties.layout.showInGame")}
                                data-tip={visible ? t("properties.layout.hideInGame") : t("properties.layout.showInGame")}
                            >
                                {/* A screen, not an eye: the eye in the layer outline hides on the canvas only. */}
                                {visible ? (
                                    <Monitor className="w-4 h-4" />
                                ) : (
                                    <MonitorOff className="w-4 h-4" />
                                )}
                            </button>
                        );
                    },
                },
            ],
            order: 3,
        }));
        // Only draws inside a list item template; elsewhere it renders nothing at all.
        fields.push(defineField<UIInspectorData, any>({
            id: "layout.visible.listItemField",
            type: "custom",
            component: LayoutVisibleListItemFieldBinding,
            order: 4,
        }));
    }
    if (sizeField) {
        fields.splice(1, 0, sizeField);
    }
    if (elements.length > 1) {
        fields.unshift(defineField<UIInspectorData, any>({
            id: "layout.addAutoLayout",
            type: "custom",
            component: MultiSelectionAutoLayoutField,
            order: -0.5,
        }));
    }

    return createPropertyEditorSchema<UIInspectorData>({
        id: `ui-layout-${primaryId}`,
        title: t("properties.layout.title"),
        fields,
    });
}

/**
 * The animation section every element gets, under whatever the widget itself declares.
 *
 * Built here rather than in each widget module: how a widget arrives and leaves is not a property of
 * being a button or an image, and eighteen modules each remembering to offer it is eighteen chances
 * to forget. No `order`, so it sorts with the unordered fields and lands last, where a section about
 * the element as a whole belongs.
 */
function createElementAnimationField(element: UIElement, t: TranslateFn): FieldDefinition<UIInspectorData> {
    return defineField<UIInspectorData, any>({
        id: "element.animation",
        type: "section",
        title: t("properties.layout.animation"),
        collapsible: true,
        defaultCollapsed: true,
        fields: [
            defineField<UIInspectorData, any>({
                id: `element.animation.editor:${element.id}`,
                type: "custom",
                component: ElementAnimationField,
            }),
        ],
    });
}

/**
 * The hover and click sounds every element but a surface's root gets, above its animation.
 *
 * Built here for the reason the animation section is: a sound is offered wherever a pointer reaches,
 * which is every widget, and one place cannot forget a type. Open when the element already plays a
 * sound, so selecting it shows what it plays; folded away otherwise.
 *
 * Keyed by element: a section holds its open state for as long as it is mounted, and under one id it
 * would carry the state of whatever was selected before - folded on a button with sounds because the
 * picture selected a moment earlier had none. Keyed by element rather than by whether it has a sound,
 * so clearing the last one does not fold the section away under the pointer.
 */
function createElementInteractionSoundField(element: UIElement, t: TranslateFn): FieldDefinition<UIInspectorData> | null {
    if (!uiElementTypeTakesInteractionSounds(element.type)) {
        return null;
    }
    return defineField<UIInspectorData, any>({
        id: `element.interactionSound:${element.id}`,
        type: "section",
        title: t("properties.interactionSound.title"),
        collapsible: true,
        defaultCollapsed: !hasUIInteractionSounds(element),
        fields: [
            defineField<UIInspectorData, any>({
                id: `element.interactionSound.editor:${element.id}`,
                type: "custom",
                component: InteractionSoundField,
            }),
        ],
    });
}

/**
 * The state picker every element with more than one look gets, above everything else in the panel.
 *
 * Ordered before the layout fields because it is not a property of the element: it decides which
 * state the fields below are editing, and which one the canvas is drawing.
 */
function createElementStateField(element: UIElement): FieldDefinition<UIInspectorData> {
    return defineField<UIInspectorData, any>({
        id: `element.state:${element.id}`,
        type: "custom",
        order: -1,
        component: ElementStateBar,
    });
}

function mergeInspectorWithLayoutSchema(
    layoutSchema: PropertyEditorSchema<UIInspectorData>,
    inspectorSchema: PropertyEditorSchema<UIInspectorData>,
    element: UIElement,
    t: TranslateFn,
): PropertyEditorSchema<UIInspectorData> {
    const layoutFields = layoutSchema.fields ?? [];
    const stateField = createElementStateField(element);
    const soundField = createElementInteractionSoundField(element, t);
    const navigationField = createElementNavigationField(element, t);
    const animationField = createElementAnimationField(element, t);
    const closingFields = [soundField, navigationField, animationField]
        .filter((field): field is FieldDefinition<UIInspectorData> => field !== null);
    const baseTitle = inspectorSchema.title ?? element.name ?? t("properties.layout.uiElement");
    const baseId = `ui-element:${element.id}`;

    if (inspectorSchema.tabs && inspectorSchema.tabs.length > 0) {
        const targetTabId =
            inspectorSchema.defaultTabId ?? inspectorSchema.tabs[0]?.id ?? null;
        const tabs = inspectorSchema.tabs.map((tab) => {
            if (targetTabId && tab.id === targetTabId) {
                return {
                    ...tab,
                    fields: [stateField, ...layoutFields, ...tab.fields, ...closingFields],
                };
            }
            return tab;
        });

        return createPropertyEditorSchema<UIInspectorData>({
            id: baseId,
            title: baseTitle,
            fields: [],
            tabs,
            defaultTabId: inspectorSchema.defaultTabId ?? tabs[0]?.id,
            onFieldChange: inspectorSchema.onFieldChange,
            showSavingIndicator: inspectorSchema.showSavingIndicator,
        });
    }

    return createPropertyEditorSchema<UIInspectorData>({
        id: baseId,
        title: baseTitle,
        fields: [stateField, ...layoutFields, ...(inspectorSchema.fields ?? []), ...closingFields],
        onFieldChange: inspectorSchema.onFieldChange,
        showSavingIndicator: inspectorSchema.showSavingIndicator,
    });
}

/**
 * Declared at module scope, not inline in the schema below: the schema is rebuilt on every document
 * revision, and an inline component would be a new type each time - React would remount the field
 * and the text cursor would leave the input on the first keystroke.
 */
function LinkedComponentParamsSection({ data, readOnly }: CustomFieldProps<UIInspectorData>) {
    return <LinkedComponentParamsField data={data} readOnly={readOnly} />;
}

function createLinkedComponentInspectorSchema(
    layoutSchema: PropertyEditorSchema<UIInspectorData>,
    element: UIElement,
    t: TranslateFn,
): PropertyEditorSchema<UIInspectorData> {
    return createPropertyEditorSchema<UIInspectorData>({
        id: `ui-linked-component:${element.id}`,
        title: element.name ?? t("properties.layout.linkedComponent"),
        fields: [
            ...(layoutSchema.fields ?? []),
            // An instance may animate even though its props come from the definition: how it arrives
            // belongs to where it was placed, the same way its position does. So does how the player
            // reaches it.
            ...[createElementNavigationField(element, t)].filter((field): field is FieldDefinition<UIInspectorData> => field !== null),
            createElementAnimationField(element, t),
            defineField<UIInspectorData, any>({
                id: "component.params",
                type: "custom",
                component: LinkedComponentParamsSection,
                order: 98,
            }),
            // First, above the frame fields: which component this is decides what every field below
            // may change, and the instance's own name sits close enough to the component's that the
            // card has to be read before anything else on the panel.
            defineField<UIInspectorData, any>({
                id: "component.linkInfo",
                type: "custom",
                component: LinkedComponentInfoField,
                order: -1,
            }),
        ],
    });
}

/**
 * Properties panel component
 * Shows properties/inspector for the selected item based on active editor
 */
export function PropertiesPanel({ panelId, payload }: PanelComponentProps) {
    const { t, tn } = useTranslation();
    const { context, isInitialized } = useWorkspace();
    const [activeAsset, setActiveAsset] = useState<Asset | null>(null);
    const [activeCharacter, setActiveCharacter] = useState<Character | null>(null);
    const [activeSetId, setActiveSetId] = useState<string | null>(null);
    /**
     * Bumped by the set service and by the asset library, and read only as a `useMemo` dependency.
     *
     * A counter rather than the values themselves: what this panel needs is "something changed, look
     * again", and holding a copy of either would be a second answer to a question the services
     * already own.
     */
    const [assetSetRevision, setAssetSetRevision] = useState(0);
    /**
     * The asset library's own counter, subscribed unconditionally.
     *
     * It used to be wired only while a set was the subject, on the reasoning that "a panel showing a
     * picture has no reason to re-run" for an import or a rename. That was wrong about this panel:
     * the story action inspector, the scene's default background and its BGM all print an asset's
     * NAME, and those records are mutated in place - so a rename left every one of them showing the
     * old word until some unrelated interaction re-rendered the rail.
     */
    const assetLibraryRevision = useAssetLibraryRevision();
    const [characterVersion, setCharacterVersion] = useState(0);
    const [uiSelection, setUISelection] = useState<UIElementSelection | null>(null);
    /** The editor tab in front when the interface selection was made. */
    const [uiSelectionTabId, setUISelectionTabId] = useState<string | null>(null);
    const [activeEditorTab, setActiveEditorTab] = useState<{ id: string; payload?: unknown } | null>(null);
    const activeEditorTabId = activeEditorTab?.id ?? null;
    const [activeSceneId, setActiveSceneId] = useState<string | null>(null);
    const [storyMotionSelection, setStoryMotionSelection] = useState<StoryMotionKeyframeSelection | null>(null);
    const [storyMotionAsset, setStoryMotionAsset] = useState<StoryMotionAssetSelection | null>(null);
    const [storyMotionAssetName, setStoryMotionAssetName] = useState<string | null>(null);
    const [storySelection, setStorySelection] = useState<StoryBlockSelection | null>(null);
    const [comparisonSelection, setComparisonSelection] = useState<ComparisonElementSelection | null>(null);
    const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
    
    // Track the current thumbnail URL and its associated thumbnailId to avoid revoking URLs still in use
    const thumbnailUrlRef = useRef<{ url: string; thumbnailId: string } | null>(null);

    // Use refs to get stable references for callbacks
    const activeAssetRef = useRef(activeAsset);
    activeAssetRef.current = activeAsset;

    const assetsService = useMemo(() => {
        if (!context || !isInitialized) return null;
        return context.services.get<AssetsService>(Services.Assets);
    }, [context, isInitialized]);

    const assetSetService = useMemo(() => {
        if (!context || !isInitialized) return null;
        return context.services.get<AssetSetService>(Services.AssetSets);
    }, [context, isInitialized]);

    const serviceAssets = useMemo(() => {
        if (!context || !isInitialized) return null;
        return context.services.get<ServiceAssetsService>(Services.ServiceAssets);
    }, [context, isInitialized]);

    const uiService = useMemo(() => {
        if (!context || !isInitialized) return null;
        return context.services.get<UIService>(Services.UI);
    }, [context, isInitialized]);

    // Which editor tab is in front, so an interface selection can be set aside while another one is.
    useEffect(() => {
        if (!uiService) return;
        const resolve = () => {
            const store = uiService.getStore();
            const tabId = store.getActiveEditorTabId();
            const tab = tabId ? store.getEditorTabs().find(entry => entry.id === tabId) ?? null : null;
            setActiveEditorTab(previous => (previous?.id === tab?.id && previous?.payload === tab?.payload
                ? previous
                : tab ? { id: tab.id, payload: tab.payload } : null));
        };
        resolve();
        return uiService.getEvents().on("editorLayoutChanged", resolve);
    }, [uiService]);

    // The position fields read the state an element is being shown in, so entering one has to rebuild
    // the schema the same way a document edit does.
    const enteredState = useEditorEnteredState();

    const storyService = useMemo(() => {
        if (!context || !isInitialized) return null;
        return context.services.get<StoryService>(Services.Story);
    }, [context, isInitialized]);

    // The header names the motion, and follows a rename made anywhere.
    const storyMotionAssetId = storyMotionAsset?.animationId ?? null;
    useEffect(() => {
        if (!storyService || !storyMotionAssetId) {
            setStoryMotionAssetName(null);
            return;
        }
        const read = () => {
            try {
                setStoryMotionAssetName(storyService.listAnimationAssets().find(entry => entry.id === storyMotionAssetId)?.name ?? null);
            } catch {
                setStoryMotionAssetName(null);
            }
        };
        read();
        return storyService.onAnimationsChanged(read);
    }, [storyMotionAssetId, storyService]);

    const documentService = useMemo<UIDocumentService | null>(() => {
        if (!context || !isInitialized) return null;
        return context.services.get<UIDocumentService>(Services.UIDocument);
    }, [context, isInitialized]);
    const graphService = useMemo(() => {
        if (!context || !isInitialized) {
            return null;
        }
        return context.services.get<UIGraphService>(Services.UIGraph);
    }, [context, isInitialized]);
    const documentVersion = useUIDocumentRevision(documentService);
    const [graphVersion, setGraphVersion] = useState(0);
    // An interface selection belongs to the tab it was made in. Switched to a blueprint, the scene
    // flow or a picture, the panel went on showing the element picked in the interface editor - a
    // subject the author can no longer see. It is hidden rather than cleared, so going back to that
    // tab (or any tab on the same page) brings it back.
    const uiSelectionInView = uiSelection
        && (uiSelectionTabId === null
            || activeEditorTabId === null
            || activeEditorTabId === uiSelectionTabId
            || (activeEditorTab?.payload as { surfaceId?: string } | undefined)?.surfaceId === uiSelection.surfaceId)
        ? uiSelection
        : null;
    const deferredUiSelection = useDeferredValue(uiSelectionInView);
    const deferredDocumentVersion = useDeferredValue(documentVersion);
    const deferredGraphVersion = useDeferredValue(graphVersion);

    useEffect(() => {
        if (!graphService) {
            return undefined;
        }
        return graphService.onGraphsChanged(() => {
            setGraphVersion(v => v + 1);
        });
    }, [graphService]);

    /**
     * The component being edited, when the component editor has nothing selected.
     *
     * Deselecting on any canvas publishes the surface as the panel's subject, and a component editor
     * runs on a `component-editor:<id>` pseudo surface that is not in `document.surfaces` - so that
     * selection used to resolve to nothing at all. It is the one moment the panel's subject is the
     * component itself rather than something inside it, which is where params are declared: its root
     * is the outline's root and therefore not selectable, so there is no element to hang them on.
     */
    const activeComponentDefinition = useMemo(() => {
        const componentId = parseComponentEditorSurfaceId(activeSceneId);
        if (!componentId || !documentService) {
            return null;
        }
        return documentService.getDocument().components?.find(item => item.id === componentId) ?? null;
    }, [activeSceneId, documentService, documentVersion]);

    const activeSceneSurface = useMemo(() => {
        if (!documentService || !activeSceneId) {
            return null;
        }
        return (
            documentService
                .getDocument()
                .surfaces.find(surface => surface.id === activeSceneId) ?? null
        );
    }, [activeSceneId, documentService, documentVersion]);

    const sceneEditorContext = useMemo<SceneEditorContext | null>(() => {
        if (!activeSceneSurface || !documentService) {
            return null;
        }
        return {
            surface: activeSceneSurface,
            documentService,
        };
    }, [activeSceneSurface, documentService, documentVersion]);

    /**
     * The live context of the story scene editor that owns the rail (null when none does).
     *
     * Read through the bridge rather than through the selection: the selection only addresses the row,
     * and this panel has to redraw when the *document* changes under it — a speaker renamed, a payload
     * edited from the row itself. `useSyncExternalStore` also makes a row→row switch land in the same
     * commit as the click, rather than waiting on the selection event's transition.
     */
    const storyInspector = useStoryInspectorState(storySelection?.tabId);
    const storySceneContext = useMemo<StorySceneEditorContext | null>(() => {
        if (!storySelection || !storyInspector) {
            return null;
        }
        return { scene: storyInspector.scene, onUpdateScene: storyInspector.onUpdateScene };
    }, [storyInspector, storySelection]);
    const storyScene = storySelection ? storyInspector?.scene ?? null : null;

    // The header states the context (which scene), the body states the subject (which row, via the
    // inspector's own heading). Restating the row here would put the same sentence on screen twice in
    // a 460px column.
    /**
     * The set the panel is showing, read back off the service every time it changes rather than
     * taken from the selection.
     *
     * The selection carries the record as it was when the row was clicked, and every edit in this
     * inspector rewrites that record - so drawing from the selection would show the author their
     * first click for as long as they kept editing.
     */
    const activeSet = useMemo(
        () => (activeSetId && assetSetService ? assetSetService.getSet(activeSetId) ?? null : null),
        [activeSetId, assetSetService, assetSetRevision],
    );

    /**
     * The library as resolution sees it, plus the names to print for a resolved variant.
     *
     * Rebuilt when the asset library changes rather than held: a set names its members by tag, so an
     * import or a retag is exactly what makes a hole fill in, and a cached list would leave the
     * inspector showing the hole.
     */
    const { setCandidates, setAssetsById } = useMemo(() => {
        const candidates: AssetSetCandidate[] = [];
        const byId = new Map<string, Asset>();
        if (!assetsService || !activeSet) {
            return { setCandidates: candidates, setAssetsById: byId as ReadonlyMap<string, Asset> };
        }
        const map = assetsService.getAssets();
        for (const bucket of Object.values(map)) {
            for (const asset of Object.values(bucket ?? {})) {
                candidates.push({ id: asset.id, type: asset.type, tags: asset.tags });
                byId.set(asset.id, asset);
            }
        }
        return { setCandidates: candidates, setAssetsById: byId as ReadonlyMap<string, Asset> };
    }, [assetsService, activeSet, assetLibraryRevision]);

    const elementSubject = useMemo(() => {
        if (!deferredUiSelection || !documentService) {
            return null;
        }
        const componentId = parseComponentEditorSurfaceId(deferredUiSelection.surfaceId);
        const document = (componentId ? createComponentDocumentServiceAdapter(documentService, componentId) : documentService).getDocument();
        return describeElementSubject(
            deferredUiSelection.elementIds.map(id => document.elements[id]).filter((element): element is UIElement => Boolean(element)),
            t,
            tn,
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the document is read by revision
    }, [deferredUiSelection, documentService, documentVersion, t, tn]);

    // Elements of one kind share their fields, so going from one to the next keeps the field in view.
    const scrollerRef = useSubjectScroll(
        elementSubject
            ? `element:${elementSubject.kind ?? ""}`
            : activeSceneId ?? activeCharacter?.profile.getId() ?? activeAsset?.id ?? activeSetId ?? null,
    );

    const panelTitle = comparisonSelection
        ? comparisonSelection.element.name || comparisonSelection.element.type
        : storyMotionSelection
        ? t("properties.panel.motionKeyframe")
        : storyMotionAsset
        ? storyMotionAssetName ?? t("properties.panel.storyMotion")
        : storyScene
        ? storyScene.name
        : elementSubject
        ? elementSubject.title
        : activeComponentDefinition
        ? activeComponentDefinition.name
        : activeSceneSurface
        ? activeSceneSurface.name
        : activeCharacter
        ? activeCharacter.profile.getProfile().name
        : activeAsset
        ? activeAsset.name
        : activeSet
        ? activeSet.name
        : t("properties.panel.title");
    const panelSubtitle = comparisonSelection
        ? comparisonSelection.versionLabel
        : storyMotionSelection || storyMotionAsset
        ? t("properties.panel.storyMotion")
        : storyScene
        ? t("properties.panel.scene")
        : elementSubject
        ? elementSubject.kind
        : activeComponentDefinition
        ? t("properties.panel.component")
        // A page or a Game UI. "Scene" is the story's word, and a page is not one.
        : activeSceneSurface
        ? getSurfaceKindNoun(activeSceneSurface, t)
        : activeCharacter
        ? t("properties.panel.character")
        : activeSet
        ? t("assets.sets.itemType")
        // The kind of asset, named the way the rename dialog names it (Image, 图片, 画像) rather than
        // by the enum value the library stores.
        : activeAsset
        ? t(`dialogs.noun.${activeAsset.type}`)
        : undefined;

    /**
     * Both halves of what the set inspector draws.
     *
     * Subscribed only while a set is the subject: the asset library emits on every import, rename
     * and retag in the project, and a panel showing a picture has no reason to re-run for any of it.
     */
    useEffect(() => {
        if (!activeSetId || !assetSetService) return;
        return assetSetService.onSetsChanged(() => setAssetSetRevision(revision => revision + 1));
    }, [activeSetId, assetSetService]);

    // Listen to selection changes
    useEffect(() => {
        if (!uiService) return;
        const store = uiService.getStore();

        /**
         * Turn the app-wide selection into this panel's subject.
         *
         * The one place that has to answer for every kind of selection there is, so it dispatches on
         * the discriminant and ends in `assertSelectionHandled`: a new member of `SelectionState`
         * fails to compile here until someone decides what the inspector shows for it. Exactly one
         * of these subjects survives a call - they are alternatives, not layers.
         */
        const setSelectionState = (selection: SelectionState) => {
            let motionSelection: StoryMotionKeyframeSelection | null = null;
            let motionAsset: StoryMotionAssetSelection | null = null;
            // A story scene editor owns the rail: the row it has focused, or the scene itself when it
            // has none. The subject travels as an address; its content arrives through the per-tab
            // bridge read below, which republishes as the document changes.
            let story: StoryBlockSelection | null = null;
            let asset: Asset | null = null;
            // Only the id: the record itself is read back off the service, see `activeSet`.
            let setId: string | null = null;
            let character: Character | null = null;
            let uiSelection: UIElementSelection | null = null;
            let sceneId: string | null = null;
            // The one subject that arrives whole: an element at a version the workspace no longer
            // holds, so there is nothing to look it up in. See `comparisonSelection.ts`.
            let comparison: ComparisonElementSelection | null = null;

            switch (selection.type) {
                case null:
                    break;
                case STORY_MOTION_KEYFRAME_SELECTION_TYPE:
                    motionSelection = selection.data;
                    break;
                case STORY_MOTION_ASSET_SELECTION_TYPE:
                    motionAsset = selection.data;
                    break;
                case STORY_BLOCK_SELECTION_TYPE:
                    story = selection.data;
                    break;
                case "asset":
                    asset = selection.data;
                    break;
                case "assetSet":
                    setId = selection.data.id;
                    break;
                case "character":
                    character = selection.data;
                    break;
                case COMPARISON_ELEMENT_SELECTION_TYPE:
                    comparison = selection.data;
                    break;
                case "element":
                    uiSelection = selection.data;
                    break;
                case "scene":
                    sceneId = selection.data;
                    break;
                default:
                    assertSelectionHandled(selection);
            }

            setStoryMotionSelection(motionSelection);
            setStoryMotionAsset(motionAsset);
            setStorySelection(story);
            setActiveAsset(asset);
            setActiveSetId(setId);
            setActiveCharacter(character);
            setUISelection(uiSelection);
            setUISelectionTabId(uiSelection ? store.getActiveEditorTabId() : null);
            setActiveSceneId(sceneId);
            setComparisonSelection(comparison);
        };

        setSelectionState(store.getSelection());

        const unsub = uiService.getEvents().on("selectionChanged", (sel) => {
            startTransition(() => {
                setSelectionState(sel);
            });
        });

        return unsub;
    }, [uiService]);

    const uiInspectorContent = useMemo(() => {
        if (!deferredUiSelection || !documentService) {
            return null;
        }
        const componentId = parseComponentEditorSurfaceId(deferredUiSelection.surfaceId);
        const inspectorDocumentService = componentId
            ? createComponentDocumentServiceAdapter(documentService, componentId)
            : documentService;
        const document = inspectorDocumentService.getDocument();
        const elements = deferredUiSelection.elementIds
            .map(id => document.elements[id])
            .filter((element): element is UIElement => Boolean(element));
        if (elements.length === 0) {
            return null;
        }

        const linkedLayoutOnly = elements.some(element => isLinkedUIComponentElement(element));
        const layoutSchema = createLayoutInspectorSchema(
            elements,
            inspectorDocumentService,
            t,
            deferredUiSelection.surfaceId,
            { linkedOnly: linkedLayoutOnly },
        );
        if (elements.length === 1) {
            const element = elements[0];
            if (isLinkedUIComponentElement(element)) {
                return (
                    <PropertyEditor
                        schema={createLinkedComponentInspectorSchema(layoutSchema, element, t)}
                        data={{ element, elements, documentService: inspectorDocumentService, surfaceId: deferredUiSelection.surfaceId }}
                    />
                );
            }
            const inspectorSchema = getElementInspector(element, inspectorDocumentService);
            const combinedSchema = mergeInspectorWithLayoutSchema(
                layoutSchema,
                // A widget with nothing of its own to declare still gets the sections every element
                // has, so the animation controls do not depend on which widget is selected.
                inspectorSchema ??
                    createPropertyEditorSchema<UIInspectorData>({
                        id: `ui-element:${element.id}`,
                        title: layoutSchema.title,
                        fields: [],
                    }),
                element,
                t,
            );
            return (
                <PropertyEditor
                    schema={combinedSchema}
                    // Guarded rather than live, because a plugin's own fields read this same object:
                    // the panel builds one `data` for the whole merged schema, so it is the one part
                    // of the widget surface the registration wrapper cannot reach. A no-op for
                    // Studio's own widget types.
                    data={guardInspectorDataForPluginWidget({ element, elements, documentService: inspectorDocumentService, surfaceId: deferredUiSelection.surfaceId })}
                />
            );
        }

        // Several elements of one widget type: that widget's own inspector, writing to all of them.
        // Linked placements keep to layout, as they do one at a time.
        const primary = elements.find(element => element.id === deferredUiSelection.primaryId) ?? elements[0];
        const sameType = elements.every(element => element.type === primary.type);
        if (sameType && !linkedLayoutOnly) {
            const touch = createSelectionTouch();
            const multiService = createMultiElementDocumentService(
                inspectorDocumentService,
                elements.map(element => element.id),
                primary.id,
                deferredUiSelection.surfaceId,
                touch,
            );
            const inspectorSchema = getElementInspector(primary, multiService);
            if (inspectorSchema) {
                const combinedSchema = mergeInspectorWithLayoutSchema(layoutSchema, inspectorSchema, primary, t);
                return (
                    <SelectionTouchProvider value={touch}>
                        <PropertyEditor
                            schema={combinedSchema}
                            data={guardInspectorDataForPluginWidget({ element: primary, elements, documentService: multiService, surfaceId: deferredUiSelection.surfaceId })}
                        />
                    </SelectionTouchProvider>
                );
            }
        }

        return (
            <PropertyEditor
                schema={layoutSchema}
                data={{ element: elements[0], elements, documentService: inspectorDocumentService, surfaceId: deferredUiSelection.surfaceId }}
            />
        );
    }, [deferredUiSelection, documentService, deferredDocumentVersion, documentVersion, enteredState, t]);

    /**
     * The rail's half of a version comparison, when one is the subject.
     *
     * A component rather than a `useMemo` because it is the one branch of this panel that can be
     * mounted on its own: everything it draws comes off the selection and the workspace, so a test
     * can put an element of a past version in front of the real inspector without a project behind
     * it. See {@link ComparisonElementInspector}.
     */
    const comparisonInspectorContent = comparisonSelection
        ? <ComparisonElementInspector selection={comparisonSelection} context={context ?? null} />
        : null;

    const selectUiCanvasElement = useCallback(
        (surfaceId: string, elementId: string) => {
            if (!context) {
                return;
            }
            context.services.get<UIService>(Services.UI).getStore().setSelection({
                type: "element",
                data: { editor: "ui", surfaceId, elementIds: [elementId], primaryId: elementId },
            });
        },
        [context],
    );

    const uiSelectionDiagnosticStrip = useMemo(() => {
        if (!deferredUiSelection || !documentService) {
            return null;
        }
        const bp = graphService?.getDocument().blueprintDocument;
        const componentId = parseComponentEditorSurfaceId(deferredUiSelection.surfaceId);
        const diagnosticDocumentService = componentId
            ? createComponentDocumentServiceAdapter(documentService, componentId)
            : documentService;
        const all = collectSurfaceDiagnostics(diagnosticDocumentService.getDocument(), deferredUiSelection.surfaceId, {
            blueprintDocument: bp,
            componentId: componentId ?? undefined,
        });
        const idSet = new Set(deferredUiSelection.elementIds);
        const picked = all.filter(d => !d.elementId || idSet.has(d.elementId)).slice(0, 5);
        if (picked.length === 0) {
            return null;
        }
        const surfaceId = deferredUiSelection.surfaceId;
        return (
            <div className="shrink-0 border-b border-warning/25 bg-warning/10 px-3 py-2 text-2xs text-warning">
                <span className="font-medium text-warning">{t("properties.diagnostics.title")}</span>
                <ul className="mt-1 list-none space-y-1 pl-0">
                    {picked.map(d => (
                        <li key={d.id} className="leading-snug">
                            {d.elementId ? (
                                <button
                                    type="button"
                                    className="w-full rounded-md px-1 py-0.5 text-left text-warning hover:bg-warning/10"
                                    onClick={() => selectUiCanvasElement(surfaceId, d.elementId!)}
                                >
                                    {d.message}
                                    <span className="ml-1 text-2xs text-primary">{t("properties.diagnostics.selectOnCanvas")}</span>
                                </button>
                            ) : (
                                <span className="text-warning">{d.message}</span>
                            )}
                        </li>
                    ))}
                </ul>
                <span className="mt-2 block text-2xs leading-snug text-fg-subtle">
                    {t("properties.diagnostics.help")}
                </span>
            </div>
        );
    }, [
        deferredUiSelection,
        documentService,
        graphService,
        deferredDocumentVersion,
        deferredGraphVersion,
        selectUiCanvasElement,
        t,
    ]);

    // Owns its own lifetime: a record edit republishes the subject without touching the file, so
    // clearing this on each new selection is what used to empty the info card. See the hook.
    const assetMetadata = useAssetInspectorMetadata(activeAsset, assetsService);

    /**
     * The selection carries a *snapshot* of the asset record. A content replacement rewrites that
     * record in place, so without this the inspector would keep showing the previous hash — and the
     * metadata read above, which keys on it, would never run.
     */
    useEffect(() => {
        if (!assetsService || !activeAsset) return;
        return assetsService.getEvents().on("updated", updated => {
            if (updated.id === activeAssetRef.current?.id) {
                setActiveAsset({ ...updated });
            }
        });
    }, [assetsService, activeAsset?.id]);

    // Listen to character changes
    useEffect(() => {
        if (!activeCharacter) return;
        const unsub = activeCharacter.subscribe(() => {
            setCharacterVersion((v) => v + 1);
        });
        return unsub;
    }, [activeCharacter]);

    // Get current thumbnailId - derived from activeCharacter and characterVersion
    const thumbnailId = useMemo(() => {
        if (!activeCharacter) return null;
        return activeCharacter.profile.getProfile().thumbnail;
    }, [activeCharacter, characterVersion]);

    // Load character thumbnail URL - only reload when thumbnailId actually changes
    useEffect(() => {
        // If no character or no thumbnailId, clear everything
        if (!activeCharacter || !thumbnailId) {
            if (thumbnailUrlRef.current) {
                URL.revokeObjectURL(thumbnailUrlRef.current.url);
                thumbnailUrlRef.current = null;
            }
            setThumbnailUrl(null);
            return;
        }

        // If URL already exists for this thumbnailId, reuse it
        if (thumbnailUrlRef.current?.thumbnailId === thumbnailId) {
            setThumbnailUrl(thumbnailUrlRef.current.url);
            return;
        }

        // Wait for services to be ready
        if (!serviceAssets) {
            return;
        }

        let cancelled = false;

        const loadThumb = async () => {
            const result = await serviceAssets.readRaw(thumbnailId);
            if (!result.ok || cancelled) {
                if (!cancelled) setThumbnailUrl(null);
                return;
            }
            // Clean up previous URL before creating new one
            if (thumbnailUrlRef.current) {
                URL.revokeObjectURL(thumbnailUrlRef.current.url);
            }
            const objectUrl = URL.createObjectURL(new Blob([new Uint8Array(result.data)]));
            if (!cancelled) {
                thumbnailUrlRef.current = { url: objectUrl, thumbnailId };
                setThumbnailUrl(objectUrl);
            } else {
                // If cancelled after creation, clean up immediately
                URL.revokeObjectURL(objectUrl);
            }
        };

        void loadThumb();

        return () => {
            cancelled = true;
            // Don't revoke here - URL might still be in state and used by React
            // It will be cleaned up when a new URL is loaded or on unmount
        };
    }, [activeCharacter, serviceAssets, thumbnailId]);

    // Cleanup thumbnail URL on unmount only
    useEffect(() => {
        return () => {
            if (thumbnailUrlRef.current) {
                URL.revokeObjectURL(thumbnailUrlRef.current.url);
                thumbnailUrlRef.current = null;
            }
        };
    }, []);

    // Stable handler for asset field updates
    const handleAssetUpdate = useCallback(
        async (field: "name" | "tags" | "description" | "modelEntry", value: any) => {
            const asset = activeAssetRef.current;
            if (!asset || !assetsService) return;

            try {
                switch (field) {
                    case "name": {
                        // Refused renames come back as a status, not a throw; the field only puts the
                        // old name back and says why when it sees one.
                        const status = await assetsService.renameAsset(asset, value);
                        if (!status.success) {
                            throw new Error(status.error);
                        }
                        break;
                    }
                    case "tags":
                        await assetsService.updateAssetTags(asset, value);
                        break;
                    case "description":
                        await assetsService.updateAssetDescription(asset, value);
                        break;
                    case "modelEntry":
                        // Extras rather than a record field: which file in a bundle is the entry is
                        // an authored decision, and it is the one part of a bundle that is not
                        // re-derived from disk on every read.
                        await assetsService.patchAssetExtras(asset, { modelEntry: value });
                        break;
                }
            } catch (err) {
                console.error(`Failed to update ${field}:`, err);
                // Rethrown so the field that asked reverts and reports it, rather than keeping a
                // value that never reached the record.
                throw err;
            }
        },
        [assetsService]
    );

    // A member of an asset set carries the set's bookkeeping among its tags; the tag list prints it in
    // the project's words, or not at all. See `readAssetTag`.
    const assetSetNaming = useAssetSetNaming({ context, isInitialized });
    const readTag = useCallback((tag: string) => readAssetTag(tag, assetSetNaming), [assetSetNaming]);

    // Build asset editor context - only recreate when necessary values change
    const assetContext = useMemo<AssetEditorContext<any> | null>(() => {
        if (!activeAsset) return null;
        return {
            asset: activeAsset,
            metadata: assetMetadata,
            onUpdate: handleAssetUpdate,
            readTag,
        };
    }, [activeAsset, assetMetadata, handleAssetUpdate, readTag]);

    // Build character editor context
    const characterContext = useMemo<CharacterEditorContext | null>(() => {
        if (!activeCharacter) return null;
        return {
            character: activeCharacter,
            thumbnailUrl,
            poses: activeCharacter.profile.appearance.getPoses().map(pose => ({ id: pose.id, name: pose.name })),
        };
    }, [activeCharacter, thumbnailUrl, characterVersion]);

    // Get asset schema
    const assetSchema = useMemo(() => {
        if (!activeAsset) return null;
        return getAssetPropertySchema(activeAsset.type, t);
    }, [activeAsset?.type, t]);

    // Build localized scene and character schemas (rebuilt when the locale changes)
    const sceneSchema = useMemo(() => scenePropertySchema(t), [t]);
    const characterSchema = useMemo(() => characterPropertySchema(t), [t]);
    const storySceneSchema = useMemo(() => storyScenePropertySchema(t), [t]);

    /**
     * The story editor's half of the rail: the focused row's inspector, or — with no row focused — the
     * scene's own fields. There is no third branch: while a scene tab is in front the panel always has
     * a subject, which is why the empty state below is reached only outside the story editor.
     */
    const storyContent = useMemo(() => {
        if (!storySelection || !storyInspector) {
            return null;
        }
        if (storyInspector.block) {
            // The inspector is a bare field stack with no chrome of its own, so the padding is here;
            // a PropertyEditor brings its own.
            return (
                <div className="p-3">
                    <ActionInspector
                        block={storyInspector.block}
                        document={storyInspector.document}
                        sceneId={storyInspector.sceneId}
                        characters={storyInspector.characters}
                        onUpdatePayload={storyInspector.onUpdatePayload}
                        onClose={storyInspector.onClose}
                        onSetDialogueCharacter={storyInspector.onSetDialogueCharacter}
                        generateTextId={storyInspector.generateTextId}
                        onCreateLayer={storyInspector.onCreateLayer}
                        onManageLayers={storyInspector.onManageLayers}
                    />
                </div>
            );
        }
        return storySceneContext ? <PropertyEditor schema={storySceneSchema} data={storySceneContext} /> : null;
    }, [storyInspector, storySceneContext, storySceneSchema, storySelection]);

    // Render appropriate property editor
    const renderPropertyEditor = () => {
        if (storyMotionSelection && storyService && uiService) {
            return (
                <StoryMotionKeyframeProperties
                    selection={storyMotionSelection}
                    storyService={storyService}
                    uiService={uiService}
                />
            );
        }
        if (storyMotionAsset && storyService && uiService) {
            return (
                <StoryMotionAssetProperties
                    key={storyMotionAsset.animationId}
                    selection={storyMotionAsset}
                    storyService={storyService}
                    uiService={uiService}
                />
            );
        }
        if (storyContent) {
            return storyContent;
        }
        // Before the live interface branch, because a comparison selection excludes one: the two are
        // alternatives, and this one carries its own document.
        if (comparisonInspectorContent) {
            return comparisonInspectorContent;
        }
        if (uiInspectorContent) {
            return (
                <UIElementInspector>
                    {uiSelectionDiagnosticStrip}
                    {uiInspectorContent}
                </UIElementInspector>
            );
        }
        if (activeComponentDefinition && documentService) {
            // A bare section stack with no PropertyEditor chrome of its own, so the padding is here.
            return (
                <div className="p-3">
                    <ComponentParamsEditor
                        component={activeComponentDefinition}
                        documentService={documentService}
                    />
                </div>
            );
        }
        if (sceneEditorContext) {
            // The page's own fields write the interface document: an agent's interface lock clamps
            // them. Freezes keep reaching them the way they always have, through the field renderer.
            return (
                <AgentEditorLockClamp area="interface">
                    <PropertyEditor schema={sceneSchema} data={sceneEditorContext} />
                </AgentEditorLockClamp>
            );
        }

        // Character editor
        if (activeCharacter && characterContext) {
            return (
                <CharacterInspector
                    schema={characterSchema}
                    data={characterContext}
                />
            );
        }

        // Asset editor
        if (activeAsset && assetContext && assetSchema) {
            return <AssetInspector schema={assetSchema} data={assetContext} />;
        }

        // Asset set editor
        if (activeSet && assetSetService) {
            return (
                <AssetSetInspector
                    set={activeSet}
                    candidates={setCandidates}
                    assetsById={setAssetsById}
                    service={assetSetService}
                    assetsService={assetsService}
                />
            );
        }

        return null;
    };

    /**
     * Nothing anywhere in the app is selected — a Dashboard tab, say. One line, centred: an empty
     * column reads as "broken" as easily as it reads as "nothing selected", so the panel says which
     * one it is. One sentence only — the earlier copy stated it twice ("No item selected" over
     * "Select an item to view its properties").
     */
    const isEmpty = !storyContent
        && !storyMotionSelection
        && !storyMotionAsset
        && !comparisonInspectorContent
        && !uiInspectorContent
        && !activeComponentDefinition
        && !sceneEditorContext
        && !activeCharacter
        && !activeAsset
        && !activeSet;
    if (isEmpty) {
        return (
            <div className="nl-editor-surface flex h-full min-h-0 items-center justify-center p-6 text-center text-xs text-fg-subtle">
                {t("properties.panel.empty")}
            </div>
        );
    }

    /**
     * The whole panel is one reading surface. Under a wallpaper it sits in a dock, so the dock's plate
     * from the background dialog decides how much of the picture reaches it (see styles.css).
     *
     * `.nl-editor-surface` is the one rule the editor's reading surfaces share (prose column, Dev Mode
     * debug panel, and this). It goes on the panel root only, which already spans the header and
     * the scroller: a second plate on the scroller would stack its alpha over the first, and the
     * field area would come out more solid than the header above it.
     *
     * An earlier version scoped this to story rows only, which left the asset, character, interface and
     * (empty, on a Dashboard tab) inspectors reading over the wallpaper. A field label is a field
     * label whatever produced it, so the plate is unconditional — the empty branch above included,
     * since that is the one the Dashboard tab shows.
     */
    return (
        <div className="nl-editor-surface h-full flex flex-col">
            {/* Header */}
            <div className="nl-frame-surface flex items-center justify-between gap-2 px-3 py-2 border-b border-edge bg-surface-sunken">
            <span className="min-w-0 truncate text-xs text-fg-muted">{panelTitle}</span>
            {panelSubtitle && (
                <span className="shrink-0 text-xs text-fg-subtle">{panelSubtitle}</span>
            )}
            </div>

            {/* Content */}
            <div ref={scrollerRef} className="flex-1 overflow-y-auto">{renderPropertyEditor()}</div>
        </div>
    );
}

/**
 * The interface branch of the inspector: it says which files it writes - both interface documents,
 * because an element edit reconciles a blueprint behind it - so a freeze that leaves them writable
 * leaves its fields working.
 *
 * It wraps the content rather than building it: the interface inspector is assembled per selection
 * several screens up, and a second assembly here would be a second schema to keep in step with the
 * first.
 */
function UIElementInspector({ children }: {
    children: React.ReactNode;
}) {
    const writes = useMemo(() => ({ scope: interfaceDocumentFreezeScope() }), []);
    return <InspectorWritesProvider value={writes}>{children}</InspectorWritesProvider>;
}

/**
 * The character branch of the inspector. Every field in the character schema writes one file - the
 * cast - so this branch can say which. The panel as a whole cannot, because it hosts a different
 * schema per selection; the branch that knows is the one that declares it, and the branches that
 * say nothing keep the conservative answer.
 */
function CharacterInspector({ schema, data }: {
    schema: PropertyEditorSchema<CharacterEditorContext>;
    data: CharacterEditorContext;
}) {
    const writes = useMemo(() => ({ scope: characterDocumentFreezeScope() }), []);
    return (
        <InspectorWritesProvider value={writes}>
            <PropertyEditor schema={schema} data={data} />
        </InspectorWritesProvider>
    );
}

/**
 * The asset branch of the inspector, `CharacterInspector`'s counterpart: every field in the asset
 * schema writes the metadata shard the asset is filed in.
 *
 * ⚠ **The scope is the whole library rather than this asset's own shard**, and that is honest: a
 * team project leaves every shard writable or none, so the narrower question would have the same
 * answer with more ways to get it wrong.
 */
function AssetInspector({ schema, data }: {
    schema: PropertyEditorSchema<AssetEditorContext>;
    data: AssetEditorContext;
}) {
    const writes = useMemo(() => ({ scope: assetLibraryFreezeScope() }), []);
    return (
        <InspectorWritesProvider value={writes}>
            <EditedAsset assetId={data.asset.id}>
                <PropertyEditor schema={schema} data={data} />
            </EditedAsset>
        </InspectorWritesProvider>
    );
}

/**
 * Every field in a schema, read-only, at any depth.
 *
 * Groups nest, so this walks rather than mapping the top level; `readOnly` is a field-definition
 * flag the framework already understands, so nothing downstream has to learn a new one.
 */
function readOnlySchema<TData>(schema: PropertyEditorSchema<TData>): PropertyEditorSchema<TData> {
    const mark = (field: FieldDefinition<TData>): FieldDefinition<TData> => {
        const nested = (field as { fields?: readonly FieldDefinition<TData>[] }).fields;
        const marked = { ...field, readOnly: true } as FieldDefinition<TData>;
        // Only the field types that carry children get them back, and the cast is what lets one walk
        // cover a union whose members do not agree on having any.
        return Array.isArray(nested)
            ? ({ ...marked, fields: nested.map(mark) } as unknown as FieldDefinition<TData>)
            : marked;
    };
    // Fields live under the tabs as well as at the top level, and the tabbed ones are where the
    // position inputs are - missing them is what let them arrive editable the first time.
    return {
        ...schema,
        fields: (schema.fields ?? []).map(mark),
        ...(schema.tabs ? { tabs: schema.tabs.map(tab => ({ ...tab, fields: (tab.fields ?? []).map(mark) })) } : {}),
    };
}

/**
 * One element of one half of a version comparison, read and not edited.
 *
 * **The inspector is version-stateless.** It holds no comparison, reads no revision and asks the
 * repository for nothing: the selection carries the element and the document it came out of, and
 * this renders them through exactly the schemas the live path uses. That is what keeps one inspector
 * rather than two - a second copy of `getElementInspector` for old documents would fall behind every
 * widget added after it.
 *
 * **Read-only twice over, because one of them is not enough.** `ReadOnlyInspection` greys every
 * control, through the guard the whole property framework already consults - so the fields, the
 * blueprint entries and the row clamps are all correct without being told that comparisons exist.
 * That is the affordance. The enforcement is the document service under it, whose every write
 * throws: the framework's clamp is a `<fieldset disabled>` and does not travel through a portal, so
 * a picker opened from inside this panel is outside it.
 *
 * **An element only one half holds is drawn in full.** A removal is in the older version and nowhere
 * else, and that is often the whole question. The strip says which version it is and that the other
 * one does not have it, rather than the panel leaving a blank - the same rule a gap between the two
 * halves keeps.
 */
export function ComparisonElementInspector({
    selection,
    context,
}: {
    selection: ComparisonElementSelection;
    context: WorkspaceContext | null;
}) {
    const { t } = useTranslation();
    const { element, document, surfaceId, counterpart, counterpartDocument } = selection;

    const built = useMemo(() => {
        /**
         * One half's inspector, whole: the frozen service, the schemas built against it, and the data
         * those schemas read. Both halves are built the same way, because a schema's getters close
         * over the service they were built with - see `comparisonFieldMarks`.
         */
        const inspectorFor = (
            subject: UIElement,
            subjectDocument: UIDocument,
        ): { schema: PropertyEditorSchema<UIInspectorData>; data: UIInspectorData } => {
            const service = createReadOnlyDocumentService(subjectDocument, context);
            const elements = [subject];
            const layoutSchema = createLayoutInspectorSchema(elements, service, t, surfaceId, {
                linkedOnly: isLinkedUIComponentElement(subject),
            });
            const schema = mergeInspectorWithLayoutSchema(
                layoutSchema,
                getElementInspector(subject, service)
                    ?? createPropertyEditorSchema<UIInspectorData>({
                        id: `ui-element:${subject.id}`,
                        title: layoutSchema.title,
                        fields: [],
                    }),
                subject,
                t,
            );
            /**
             * Read-only stamped onto the schema itself, not left to the freeze guard.
             *
             * The guard sets this flag on the field types that honour it and wraps the ones that do
             * not in a disabled fieldset - but a schema built here can reach the inspector through a
             * path where the guard has not been consulted, and a field that honours the flag gets no
             * fieldset to fall back on. That is not theoretical: the position inputs arrived on
             * screen editable in a comparison, which offers the author a write this view cannot
             * perform. Stamping it at the source means every field is read-only whatever route it
             * takes, and the guard's clamp remains the second line rather than the only one.
             */
            return {
                schema: readOnlySchema(schema),
                // The frozen service refuses writes but still answers `getContext()` with the live
                // workspace, so a plugin widget drawn in a comparison needs the same guard the live
                // panel applies.
                data: guardInspectorDataForPluginWidget({ element: subject, elements, documentService: service, surfaceId }),
            };
        };

        const here = inspectorFor(element, document);
        const there = counterpart && counterpartDocument
            ? inspectorFor(counterpart, counterpartDocument)
            : null;
        const marks = collectComparisonFieldMarks(here, there, value =>
            t("documentDiff.inspector.differs", {
                version: selection.counterpartLabel,
                value: describeComparisonValue(value, t("documentDiff.inspector.noValue")),
            }),
        );
        return { schema: here.schema, data: here.data, marks };
    }, [element, document, surfaceId, counterpart, counterpartDocument, selection.counterpartLabel, context, t]);

    return (
        <ReadOnlyInspection>
            <div
                data-comparison-strip
                className="nl-frame-surface shrink-0 border-b border-edge bg-surface-canvas/60 px-3 py-2 text-2xs text-fg-subtle"
            >
                <span className="font-medium text-fg-muted">
                    {t("documentDiff.inspector.version", { version: selection.versionLabel })}
                </span>
                {counterpart === null && (
                    <span className="ml-2 text-warning">
                        {t("documentDiff.inspector.onlyHere", { version: selection.counterpartLabel })}
                    </span>
                )}
                <span className="mt-1 block leading-snug">{t("documentDiff.inspector.readOnly")}</span>
            </div>
            <ComparisonFieldMarksProvider marks={built.marks}>
                <PropertyEditor schema={built.schema} data={built.data} />
            </ComparisonFieldMarksProvider>
        </ReadOnlyInspection>
    );
}
