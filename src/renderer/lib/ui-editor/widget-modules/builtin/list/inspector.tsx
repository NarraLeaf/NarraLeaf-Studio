import { useReadMixed } from "@/apps/workspace/modules/properties/framework/selectionValue";
import { MixedValueScope, useMixedValue } from "@/lib/components/elements/mixedValue";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp } from "lucide-react";
import { getSupportedEffectKindsForWidgetType } from "@shared/types/ui-editor/effects";
import { createPropertyEditorSchema, defineField } from "@/apps/workspace/modules/properties/framework";
import { parseColorValue, serializeColorValue } from "@/apps/workspace/modules/properties/framework/utils/colorUtils";
import type {
    ColorValue,
    CustomFieldProps,
    InlineRowItemContext,
} from "@/apps/workspace/modules/properties/framework/types";
import type { ImageFill } from "@shared/types/ui-editor/imageFill";
import { defaultContainerWidgetProps } from "@shared/types/ui-editor/container";
import { NumericDraftEnhancedInput } from "@/lib/components/inputs/NumericDraftEnhancedInput";
import { Button } from "@/lib/components/elements/Button";
import { InspectOnlyButton } from "@/lib/components/elements/InspectOnlyButton";
import { Select } from "@/lib/components/elements/Select";
import type { UIInspectorData, InspectorContext } from "@/lib/ui-editor/widget-modules/types";
import { getListProps } from "./helpers";
import type { TextWritingMode } from "@/lib/ui-editor/widget-modules/shared/text/verticalTypography";
import type { ListDirection, ListWidgetProps } from "./types";
import { ReadonlyBlueprintSection } from "@/lib/ui-editor/widget-modules/shared/blueprint/ReadonlyBlueprintSection";
import { StaticEffectsSection } from "@/lib/ui-editor/widget-modules/shared/effects/StaticEffectsSection";
import { createInitialContainerAppearance } from "@/lib/ui-editor/widget-modules/shared/appearance/initialAppearanceModel";
import { CompactModuleCard } from "@/lib/ui-editor/widget-modules/shared/appearance/compact/CompactModuleCard";
import { controlButtonClass } from "@/lib/ui-editor/widget-modules/shared/chrome/constants";
import { i18nStore, useTranslation } from "@/lib/i18n";
import { useFloatingLayer, useHostDocument, useHostWindow } from "@/lib/components/layout";
import { resolveUIStruct } from "@shared/types/ui-editor/builtinStructs";
import { findUIElementSurfaceId } from "@shared/types/ui-editor/frame";
import { getUIPageParams } from "@shared/types/ui-editor/pageParams";
import type { UIAppSurface } from "@shared/types/ui-editor/document";
import { uiStructFieldLabel, type UIStructDef, type UIStructField } from "@shared/types/ui-editor/struct";
import { ListContentModal } from "./ListContentModal";
import { PageAnimationEditor } from "@/lib/ui-editor/widget-modules/shared/page-animation/PageAnimationEditor";
import {
    isDefaultUIPageAnimationSettings,
    normalizeUIPageAnimationSettings,
} from "@shared/types/ui-editor/pageAnimation";
import type {
    UIListItemsBinding,
    UIListScrollbarPartStyle,
    UIListScrollbarProps,
} from "@shared/types/ui-editor/list";

function scrollbarPartContainerProps(style: UIListScrollbarPartStyle): Record<string, unknown> {
    const props = {
        ...defaultContainerWidgetProps,
        layoutKind: "free" as const,
        clipContent: true,
        backgroundColor: style.backgroundColor,
        fillType: style.fillType,
        imageFill: style.imageFill ?? null,
        backgroundImage: style.backgroundImage,
        backgroundFit: style.backgroundFit,
        fillOpacity: style.fillOpacity,
        borderRadius: style.borderRadius,
        borderRadiusTL: style.borderRadius,
        borderRadiusTR: style.borderRadius,
        borderRadiusBL: style.borderRadius,
        borderRadiusBR: style.borderRadius,
        borderRadiusLinked: true,
        borderColor: style.borderColor,
        borderWidth: style.borderWidth,
        borderStyle: style.borderStyle,
        strokeVisible: style.borderWidth > 0,
        strokeOpacity: 1,
        strokeAlign: "inside" as const,
        strokeSide: "all",
        borderJoin: "round" as const,
    };
    return {
        ...props,
        appearance: createInitialContainerAppearance(props),
    };
}

const LIST_SPACING_MAX_PX = 512;

function clampListSpacingPx(value: number, max = LIST_SPACING_MAX_PX): number {
    return Math.max(0, Math.min(max, value));
}

function clampListMetricPx(value: number, min: number, max = LIST_SPACING_MAX_PX): number {
    return Math.max(min, Math.min(max, value));
}

function getLiveListProps(data: UIInspectorData): ListWidgetProps {
    const live = data.documentService.getDocument().elements[data.element.id] ?? data.element;
    return getListProps(live);
}

function patchListProps(data: UIInspectorData, partial: Partial<ListWidgetProps>): void {
    const live = data.documentService.getDocument().elements[data.element.id] ?? data.element;
    data.documentService.updateElementProps(data.element.id, {
        ...live.props,
        ...partial,
    });
}

function patchListScrollbarProps(data: UIInspectorData, partial: Partial<UIListScrollbarProps>): void {
    const current = getLiveListProps(data);
    patchListProps(data, {
        scrollbar: {
            ...current.scrollbar,
            ...partial,
        },
    });
}

function FieldLabel({ children }: { children: string }) {
    return <span className="text-2xs text-fg-muted">{children}</span>;
}

function ListNumberControl({
    label,
    value,
    draftResetKey,
    onFiniteNumber,
    min = 0,
    max = LIST_SPACING_MAX_PX,
    unit = "px",
}: {
    label: string;
    value: number;
    draftResetKey: string;
    onFiniteNumber: (value: number) => void;
    min?: number;
    max?: number;
    unit?: string;
}) {
    return (
        <div className="flex min-w-[6rem] flex-1 flex-col gap-1">
            <FieldLabel>{label}</FieldLabel>
            <NumericDraftEnhancedInput
                committedDisplay={String(value)}
                draftResetKey={draftResetKey}
                onFiniteNumber={onFiniteNumber}
                inputMode="numeric"
                type="number"
                min={min}
                max={max}
                unit={unit}
                className="w-full min-w-0"
                selectAllOnFocus
            />
        </div>
    );
}

function ListSelectControl({
    label,
    value,
    options,
    onChange,
}: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
}) {
    return (
        <div className="flex min-w-[8rem] flex-1 flex-col gap-1">
            <FieldLabel>{label}</FieldLabel>
            <Select
                value={value}
                options={options}
                onChange={next => onChange(String(next))}
                fullWidth
                portalMenu
            />
        </div>
    );
}

function listPaddingsUniform(current: ListWidgetProps): boolean {
    return (
        current.contentPaddingTop === current.contentPaddingRight &&
        current.contentPaddingTop === current.contentPaddingBottom &&
        current.contentPaddingTop === current.contentPaddingLeft
    );
}

const PADDING_KEYS = ["contentPaddingTop", "contentPaddingRight", "contentPaddingBottom", "contentPaddingLeft"] as const;

function ListContentPaddingEditor({
    data,
    current,
    draftResetKey,
    onPatch,
    readOnly = false,
}: {
    data: UIInspectorData;
    current: ListWidgetProps;
    draftResetKey: string;
    onPatch: (partial: Partial<ListWidgetProps>) => void;
    /**
     * Threaded down from the field, because the per-side popover is a portal and so is outside
     * whatever the properties framework has clamped around this field's subtree.
     */
    readOnly?: boolean;
}) {
    const { t } = useTranslation();
    const readMixed = useReadMixed();
    const mixed = (keys: readonly (typeof PADDING_KEYS)[number][]) =>
        readMixed(data, d => keys.map(key => getLiveListProps(d)[key]));
    const [sidesOpen, setSidesOpen] = useState(false);
    const [popoverPos, setPopoverPos] = useState({ left: 0, top: 0, width: 280 });
    const anchorRef = useRef<HTMLDivElement | null>(null);
    const panelRef = useRef<HTMLDivElement | null>(null);
    const hostWindow = useHostWindow();
    const hostDocument = useHostDocument();

    useEffect(() => {
        setSidesOpen(false);
    }, [draftResetKey]);

    const patchPadding = useCallback(
        (partial: Partial<ListWidgetProps>) => {
            onPatch(partial);
        },
        [onPatch],
    );

    const uniform = listPaddingsUniform(current);
    const uniformDisplay = uniform ? String(current.contentPaddingTop) : "";
    const uniformPlaceholder = uniform ? undefined : "-";

    const setUniformPadding = useCallback(
        (value: number) => {
            const next = clampListSpacingPx(value);
            patchPadding({
                contentPaddingTop: next,
                contentPaddingRight: next,
                contentPaddingBottom: next,
                contentPaddingLeft: next,
            });
        },
        [patchPadding],
    );

    const setSidePadding = useCallback(
        (
            key:
                | "contentPaddingTop"
                | "contentPaddingRight"
                | "contentPaddingBottom"
                | "contentPaddingLeft",
            value: number,
        ) => {
            patchPadding({ [key]: clampListSpacingPx(value) });
        },
        [patchPadding],
    );

    const closeSides = useCallback(() => setSidesOpen(false), []);

    // Focus goes into the popover, Escape closes it without reaching the inspector it was opened
    // from (portal events bubble through the React tree), Tab out of it closes it, and closing hands
    // focus back to the chevron.
    useFloatingLayer({
        open: sidesOpen,
        onClose: closeSides,
        panelRef,
        ownerRefs: [anchorRef],
    });

    useLayoutEffect(() => {
        if (!sidesOpen || !anchorRef.current) {
            return;
        }

        const updatePosition = () => {
            const anchor = anchorRef.current;
            if (!anchor) {
                return;
            }
            const rect = anchor.getBoundingClientRect();
            const panelHeight = panelRef.current?.getBoundingClientRect().height ?? 140;
            const viewportPadding = 8;
            const width = Math.min(Math.max(rect.width, 260), hostWindow.innerWidth - viewportPadding * 2);
            let left = rect.left;
            let top = rect.bottom + 6;

            if (left + width > hostWindow.innerWidth - viewportPadding) {
                left = hostWindow.innerWidth - width - viewportPadding;
            }
            if (left < viewportPadding) {
                left = viewportPadding;
            }
            if (top + panelHeight > hostWindow.innerHeight - viewportPadding) {
                top = rect.top - panelHeight - 6;
            }
            if (top < viewportPadding) {
                top = viewportPadding;
            }

            setPopoverPos({ left, top, width });
        };

        updatePosition();
        hostWindow.addEventListener("resize", updatePosition);
        hostWindow.addEventListener("scroll", updatePosition, true);
        return () => {
            hostWindow.removeEventListener("resize", updatePosition);
            hostWindow.removeEventListener("scroll", updatePosition, true);
        };
    }, [hostWindow, sidesOpen]);

    useEffect(() => {
        if (!sidesOpen) {
            return;
        }

        const handlePointerDown = (event: MouseEvent) => {
            const target = event.target as Node | null;
            if (!target) {
                return;
            }
            if (anchorRef.current?.contains(target) || panelRef.current?.contains(target)) {
                return;
            }
            closeSides();
        };

        const timer = hostWindow.setTimeout(() => {
            hostDocument.addEventListener("mousedown", handlePointerDown, true);
        }, 0);

        return () => {
            hostWindow.clearTimeout(timer);
            hostDocument.removeEventListener("mousedown", handlePointerDown, true);
        };
    }, [closeSides, hostDocument, hostWindow, sidesOpen]);

    const sides = [
        { key: "contentPaddingTop" as const, label: t("widgets.sides.top") },
        { key: "contentPaddingRight" as const, label: t("widgets.sides.right") },
        { key: "contentPaddingBottom" as const, label: t("widgets.sides.bottom") },
        { key: "contentPaddingLeft" as const, label: t("widgets.sides.left") },
    ];

    const popover =
        sidesOpen && typeof globalThis.document !== "undefined"
            ? createPortal(
                  <div
                      ref={panelRef}
                      role="dialog"
                      aria-label={t("widgets.list.contentPaddingDialog")}
                      className="fixed z-[70] rounded-lg border border-edge bg-surface-raised p-3 shadow-2xl"
                      style={{
                          left: popoverPos.left,
                          top: popoverPos.top,
                          width: popoverPos.width,
                          maxWidth: "calc(100vw - 16px)",
                      }}
                      onMouseDown={event => event.stopPropagation()}
                  >
                      <p className="mb-2 text-2xs text-fg-muted">{t("widgets.perSidePx")}</p>
                      {/* The popover's own clamp: it is a portal into `document.body`, so the
                          `<fieldset disabled>` the properties framework puts around this field never
                          reaches it. All four boxes write, and there is nothing here to exempt. */}
                      <fieldset
                          disabled={readOnly}
                          aria-readonly={readOnly || undefined}
                          style={{ display: "contents" }}
                      >
                          <div className="grid grid-cols-2 gap-2 min-w-0">
                              {sides.map(({ key, label }) => (
                                  <div key={key} className="flex min-w-0 flex-col gap-1">
                                      <span className="text-2xs text-fg-muted">{label}</span>
                                      <NumericDraftEnhancedInput
                                          mixed={mixed([key])}
                                          committedDisplay={String(current[key])}
                                          draftResetKey={`${draftResetKey}-pad-${key}`}
                                          onFiniteNumber={value => setSidePadding(key, value)}
                                          inputMode="numeric"
                                          type="number"
                                          min={0}
                                          max={LIST_SPACING_MAX_PX}
                                          unit="px"
                                          aria-label={t("widgets.list.contentPaddingSide", { side: label })}
                                          data-tip={t("widgets.list.contentPaddingSide", { side: label })}
                                          className="w-full min-w-0"
                                          selectAllOnFocus
                                      />
                                  </div>
                              ))}
                          </div>
                      </fieldset>
                  </div>,
                  hostDocument.body,
              )
            : null;

    return (
        <>
            <div ref={anchorRef} className="flex min-w-0 w-full flex-col gap-1 self-start">
                <FieldLabel>{t("widgets.list.contentPadding")}</FieldLabel>
                <div className="flex min-w-0 flex-nowrap items-stretch gap-2">
                    <div className="min-w-0 flex-1">
                        <NumericDraftEnhancedInput
                            mixed={mixed(PADDING_KEYS)}
                            committedDisplay={uniformDisplay}
                            draftResetKey={`${draftResetKey}-pad-u`}
                            onFiniteNumber={setUniformPadding}
                            inputMode="numeric"
                            type="number"
                            min={0}
                            max={LIST_SPACING_MAX_PX}
                            unit="px"
                            placeholder={uniformPlaceholder}
                            aria-label={t("widgets.list.contentPaddingAll")}
                            data-tip={t("widgets.list.contentPaddingAll")}
                            className="w-full min-w-0"
                            selectAllOnFocus
                        />
                    </div>
                    {/* Opening the popover only shows what the four edges are set to - the writing is
                        done by the boxes inside it, which carry their own clamp above. As a
                        `<button>` the field's `<fieldset disabled>` caught this chevron, so on a
                        frozen project a list with uneven padding showed "-" in the all-sides box and
                        the four numbers behind it could not be reached at all. */}
                    <InspectOnlyButton
                        onClick={() => setSidesOpen(open => !open)}
                        aria-expanded={sidesOpen}
                        aria-label={sidesOpen ? t("widgets.list.contentPaddingPerSideClose") : t("widgets.list.contentPaddingPerSideEdit")}
                        className={`${controlButtonClass(sidesOpen)} cursor-default`}
                        data-tip={t("widgets.list.contentPaddingPerSide")}
                    >
                        {sidesOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </InspectOnlyButton>
                </div>
            </div>
            {popover}
        </>
    );
}

function ScrollbarCustomizeField(props: CustomFieldProps<UIInspectorData>) {
    const { t } = useTranslation();
    const { element, documentService, surfaceId } = props.data;
    const document = documentService.getDocument();
    const live = document.elements[element.id] ?? element;
    const listProps = getListProps(live);
    const hasAuthoredParts = Boolean(
        listProps.scrollbar.trackElementId &&
        listProps.scrollbar.thumbElementId &&
        document.elements[listProps.scrollbar.trackElementId] &&
        document.elements[listProps.scrollbar.thumbElementId],
    );

    const createParts = () => {
        const action = () => {
            const track = documentService.createElement(element.id, "nl.container", {
                x: 0,
                y: 0,
                width: listProps.scrollbar.thickness,
                height: Math.max(32, element.layout.height - listProps.scrollbar.contentInset * 2),
            });
            documentService.updateElementExtra(track.id, { listSlot: "scrollbarTrack" });
            documentService.updateElementProps(track.id, {
                ...scrollbarPartContainerProps(listProps.scrollbar.trackStyle),
            });

            const thumb = documentService.createElement(element.id, "nl.container", {
                x: 0,
                y: 0,
                width: listProps.scrollbar.thickness,
                height: listProps.scrollbar.minThumbLength,
            });
            documentService.updateElementExtra(thumb.id, { listSlot: "scrollbarThumb" });
            documentService.updateElementProps(thumb.id, {
                ...scrollbarPartContainerProps(listProps.scrollbar.thumbStyle),
            });

            const nextScrollbar: UIListScrollbarProps = {
                ...listProps.scrollbar,
                trackElementId: track.id,
                thumbElementId: thumb.id,
            };
            documentService.updateElementProps(element.id, {
                ...(documentService.getDocument().elements[element.id]?.props ?? element.props),
                scrollbar: nextScrollbar,
            });
        };

        if (surfaceId) {
            documentService.runSurfaceHistoryTransaction(surfaceId, action);
        } else {
            action();
        }
    };

    return (
        <div className="space-y-2">
            <Button
                type="button"
                variant="secondary"
                size="md"
                fullWidth
                className="text-xs"
                disabled={hasAuthoredParts}
                onClick={createParts}
            >
                {hasAuthoredParts ? t("widgets.list.scrollbarPartsCreated") : t("widgets.list.customizeScrollbar")}
            </Button>
            {hasAuthoredParts ? (
                <p className="text-2xs leading-snug text-fg-subtle">
                    {t("widgets.list.scrollbarPartsAuthoredHint")}
                </p>
            ) : (
                <p className="text-2xs leading-snug text-fg-subtle">
                    {t("widgets.list.scrollbarCustomizeHint")}
                </p>
            )}
        </div>
    );
}

function hasAuthoredScrollbarParts(data: UIInspectorData): boolean {
    const document = data.documentService.getDocument();
    const live = document.elements[data.element.id] ?? data.element;
    const listProps = getListProps(live);
    return Boolean(
        listProps.scrollbar.trackElementId &&
        listProps.scrollbar.thumbElementId &&
        document.elements[listProps.scrollbar.trackElementId] &&
        document.elements[listProps.scrollbar.thumbElementId],
    );
}

function ListToggleControl({
    label,
    checked: ownChecked,
    onChange,
}: {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}) {
    const mixed = useMixedValue();
    const checked = !mixed && ownChecked;
    return (
        <button
            type="button"
            className="flex h-9 w-full items-center justify-between gap-3 rounded-md border border-edge bg-transparent px-2.5 text-left text-xs font-medium text-fg transition hover:bg-fill-subtle focus:outline-none"
            aria-pressed={mixed ? "mixed" : checked}
            onClick={() => {
                mixed?.touch();
                onChange(!checked);
            }}
        >
            <span className="min-w-0 truncate">{label}</span>
            <span
                className={`relative h-5 w-9 shrink-0 rounded-full border transition ${
                    checked ? "border-primary/60 bg-primary/30" : "border-edge bg-fill-subtle"
                }`}
                aria-hidden="true"
            >
                <span
                    className={`absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-fg shadow transition ${
                        mixed ? "left-[9px]" : checked ? "left-[17px]" : "left-0.5"
                    }`}
                />
            </span>
        </button>
    );
}

function ListLayoutField(props: CustomFieldProps<UIInspectorData>) {
    const { t } = useTranslation();
    const current = getLiveListProps(props.data);
    const readMixed = useReadMixed();
    const mixed = (key: keyof typeof current) => readMixed(props.data, d => getLiveListProps(d)[key]);
    const patch = (partial: Partial<ListWidgetProps>) => patchListProps(props.data, partial);
    const draftResetKey = props.data.element.id;
    const directionOptions = [
        { value: "vertical", label: t("widgets.vertical") },
        { value: "horizontal", label: t("widgets.horizontal") },
    ];

    return (
        <div className="space-y-2 min-w-0">
            <CompactModuleCard title={t("widgets.list.flow")}>
                <div className="flex flex-wrap gap-2 min-w-0">
                    <MixedValueScope value={mixed("repeatDirection")}>
                        <ListSelectControl
                            label={t("widgets.direction")}
                            value={current.repeatDirection}
                            options={directionOptions}
                            onChange={value => patch({ repeatDirection: value as ListDirection })}
                        />
                    </MixedValueScope>
                    <MixedValueScope value={mixed("itemGap")}>
                        <ListNumberControl
                            label={t("widgets.gap")}
                            value={current.itemGap}
                            draftResetKey={`${draftResetKey}-item-gap`}
                            onFiniteNumber={value => patch({ itemGap: clampListSpacingPx(value, 128) })}
                            max={128}
                        />
                    </MixedValueScope>
                    <MixedValueScope value={mixed("writingMode")}>
                        <ListSelectControl
                            label={t("widgets.typography.writingMode")}
                            value={current.writingMode}
                            options={[
                                { value: "horizontal-tb", label: t("widgets.typography.writingHorizontal") },
                                { value: "vertical-rl", label: t("widgets.typography.writingVerticalRl") },
                                { value: "vertical-lr", label: t("widgets.typography.writingVerticalLr") },
                            ]}
                            onChange={value => patch({ writingMode: value as TextWritingMode })}
                        />
                    </MixedValueScope>
                </div>
                <div className="mt-2">
                    <MixedValueScope value={mixed("repeatWrap")}>
                        <ListToggleControl
                            label={t("widgets.wrap")}
                            checked={current.repeatWrap}
                            onChange={repeatWrap => patch({ repeatWrap })}
                        />
                    </MixedValueScope>
                </div>
                <div className="mt-2">
                    <ListContentPaddingEditor
                        data={props.data}
                        current={current}
                        draftResetKey={draftResetKey}
                        onPatch={patch}
                        readOnly={props.readOnly}
                    />
                </div>
                <div className="mt-2">
                    <MixedValueScope value={mixed("dragContentScroll")}>
                        <ListToggleControl
                            label={t("widgets.list.dragToScroll")}
                            checked={current.dragContentScroll}
                            onChange={dragContentScroll => patch({ dragContentScroll })}
                        />
                    </MixedValueScope>
                </div>
            </CompactModuleCard>
        </div>
    );
}

function ListTemplateField(props: CustomFieldProps<UIInspectorData>) {
    const { t } = useTranslation();
    const current = getLiveListProps(props.data);
    const readMixed = useReadMixed();
    const mixed = (key: keyof typeof current) => readMixed(props.data, d => getLiveListProps(d)[key]);
    const patch = (partial: Partial<ListWidgetProps>) => patchListProps(props.data, partial);
    const draftResetKey = props.data.element.id;
    const directionOptions = [
        { value: "vertical", label: t("widgets.vertical") },
        { value: "horizontal", label: t("widgets.horizontal") },
    ];

    return (
        <div className="space-y-2 min-w-0">
            <CompactModuleCard title={t("widgets.list.cellContent")}>
                <div className="flex flex-wrap gap-2 min-w-0">
                    <MixedValueScope value={mixed("templateDirection")}>
                        <ListSelectControl
                            label={t("widgets.direction")}
                            value={current.templateDirection}
                            options={directionOptions}
                            onChange={value => patch({ templateDirection: value as ListDirection })}
                        />
                    </MixedValueScope>
                    <MixedValueScope value={mixed("templateGap")}>
                        <ListNumberControl
                            label={t("widgets.gap")}
                            value={current.templateGap}
                            draftResetKey={`${draftResetKey}-template-gap`}
                            onFiniteNumber={value => patch({ templateGap: clampListSpacingPx(value, 128) })}
                            max={128}
                        />
                    </MixedValueScope>
                </div>
            </CompactModuleCard>
        </div>
    );
}

function ListScrollbarField(props: CustomFieldProps<UIInspectorData>) {
    const { t } = useTranslation();
    const current = getLiveListProps(props.data);
    const scrollbar = current.scrollbar;
    const readMixed = useReadMixed();
    const mixed = (key: keyof UIListScrollbarProps) => readMixed(props.data, d => getLiveListProps(d).scrollbar[key]);
    const authored = hasAuthoredScrollbarParts(props.data);
    const patchScrollbar = (partial: Partial<UIListScrollbarProps>) => {
        patchListScrollbarProps(props.data, partial);
    };
    const draftResetKey = props.data.element.id;
    const scrollbarSideOptions = [
        { value: "right", label: t("widgets.sides.right") },
        { value: "left", label: t("widgets.sides.left") },
        { value: "bottom", label: t("widgets.sides.bottom") },
        { value: "top", label: t("widgets.sides.top") },
    ];
    const scrollbarVisibilityOptions = [
        { value: "auto", label: t("widgets.list.visibilityAuto") },
        { value: "always", label: t("widgets.list.visibilityAlways") },
        { value: "hidden", label: t("widgets.list.visibilityHidden") },
    ];

    return (
        <div className="space-y-2 min-w-0">
            <CompactModuleCard title={t("widgets.list.behavior")}>
                <MixedValueScope value={mixed("enabled")}>
                    <ListToggleControl
                        label={t("widgets.list.enabled")}
                        checked={scrollbar.enabled}
                        onChange={enabled => patchScrollbar({ enabled })}
                    />
                </MixedValueScope>
                <div className="mt-2 flex flex-wrap gap-2 min-w-0">
                    <MixedValueScope value={mixed("side")}>
                        <ListSelectControl
                            label={t("widgets.list.side")}
                            value={scrollbar.side}
                            options={scrollbarSideOptions}
                            onChange={value => patchScrollbar({ side: value as UIListScrollbarProps["side"] })}
                        />
                    </MixedValueScope>
                    <MixedValueScope value={mixed("visibility")}>
                        <ListSelectControl
                            label={t("widgets.list.visibility")}
                            value={scrollbar.visibility}
                            options={scrollbarVisibilityOptions}
                            onChange={value => patchScrollbar({ visibility: value as UIListScrollbarProps["visibility"] })}
                        />
                    </MixedValueScope>
                </div>
            </CompactModuleCard>

            <CompactModuleCard title={authored ? t("widgets.list.contentReserve") : t("widgets.list.defaultMetrics")}>
                {authored ? (
                    <MixedValueScope value={mixed("contentInset")}>
                        <ListNumberControl
                            label={t("widgets.list.inset")}
                            value={scrollbar.contentInset}
                            draftResetKey={`${draftResetKey}-scrollbar-inset`}
                            onFiniteNumber={value => patchScrollbar({ contentInset: clampListSpacingPx(value, 64) })}
                            max={64}
                        />
                    </MixedValueScope>
                ) : (
                    <div className="flex flex-wrap gap-2 min-w-0">
                        <MixedValueScope value={mixed("thickness")}>
                            <ListNumberControl
                                label={t("widgets.list.thickness")}
                                value={scrollbar.thickness}
                                draftResetKey={`${draftResetKey}-scrollbar-thickness`}
                                onFiniteNumber={value => patchScrollbar({ thickness: clampListMetricPx(value, 2, 64) })}
                                min={2}
                                max={64}
                            />
                        </MixedValueScope>
                        <MixedValueScope value={mixed("contentInset")}>
                            <ListNumberControl
                                label={t("widgets.list.inset")}
                                value={scrollbar.contentInset}
                                draftResetKey={`${draftResetKey}-scrollbar-inset`}
                                onFiniteNumber={value => patchScrollbar({ contentInset: clampListSpacingPx(value, 64) })}
                                max={64}
                            />
                        </MixedValueScope>
                        <MixedValueScope value={mixed("minThumbLength")}>
                            <ListNumberControl
                                label={t("widgets.list.minThumb")}
                                value={scrollbar.minThumbLength}
                                draftResetKey={`${draftResetKey}-scrollbar-min-thumb`}
                                onFiniteNumber={value => patchScrollbar({ minThumbLength: clampListMetricPx(value, 8, 256) })}
                                min={8}
                                max={256}
                            />
                        </MixedValueScope>
                    </div>
                )}
            </CompactModuleCard>
        </div>
    );
}

function ListEffectsField(props: CustomFieldProps<UIInspectorData>) {
    const el = props.data.element;
    const live =
        props.data.documentService.getDocument().elements[el.id] ?? el;
    const flat = getListProps(live);
    return (
        <StaticEffectsSection
            effects={flat.effects}
            onChange={next => {
                const docEl =
                    props.data.documentService.getDocument().elements[el.id] ??
                    live;
                props.data.documentService.updateElementProps(el.id, {
                    ...docEl.props,
                    effects: next,
                });
            }}
            supportedKinds={getSupportedEffectKindsForWidgetType("nl.list")}
            draftResetKey={el.id}
        />
    );
}

function listStruct(data: UIInspectorData): UIStructDef | null {
    return resolveUIStruct(data.documentService.getDocument(), getLiveListProps(data).itemStructId);
}

function listStructFields(data: UIInspectorData): UIStructField[] {
    return listStruct(data)?.fields ?? [];
}

/**
 * The fields a row can be keyed by, plus the position fallback.
 *
 * Only string and number fields are offered: a key has to survive being written into a DOM key and
 * compared, and a picture or a nested object has no stable spelling to do that with.
 */
function listKeyFieldOptions(data: UIInspectorData): { value: string; label: string }[] {
    const { t } = i18nStore.getTranslator();
    return [
        { value: "", label: t("widgets.list.keyFieldByIndex") },
        ...listStructFields(data)
            .filter(field => field.type === "string" || field.type === "number")
            .map(field => ({ value: field.id, label: uiStructFieldLabel(field) })),
    ];
}

/**
 * The way in to the item table, and a readout of what the list is made of.
 *
 * The field names rather than a count: "title, subtitle, thumb" answers "what is a row here" in the
 * same glance, and a count answers a question nobody asked.
 */
function ListContentField(props: CustomFieldProps<UIInspectorData>) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const data = props.data;
    const element = data.element;
    const current = getLiveListProps(data);
    const struct = listStruct(data);
    const fields = struct?.fields ?? [];
    const summary = fields.length > 0
        ? fields.map(uiStructFieldLabel).join(" · ")
        : t("struct.field.none");

    return (
        <div className="flex flex-col gap-1">
            <Button
                type="button"
                size="sm"
                variant="secondary"
                className="w-full justify-center"
                onClick={() => setOpen(true)}
            >
                {t("widgets.list.editContent")}
            </Button>
            <span className="truncate text-2xs text-fg-subtle" data-tip={summary}>
                {summary}
            </span>
            <ListContentModal
                isOpen={open}
                onClose={() => setOpen(false)}
                struct={struct}
                structId={current.itemStructId ?? null}
                items={current.items}
                generateFieldId={() => data.documentService.generateId()}
                onFieldsChange={next => data.documentService.setListItemStructFields(element.id, next)}
                onShapeChange={shapeId => data.documentService.setListItemStructShape(element.id, shapeId)}
                onItemsChange={next => patchListProps(data, { items: next })}
            />
        </div>
    );
}

/**
 * How a row arrives and leaves.
 *
 * The Surface's own animation editor, with the child-timing half shown: on a list, "stagger" is the
 * gap between one row and the next, which is the same sentence it means on a container. It is the
 * list that owns this rather than the item template, so that turning it on is one decision about
 * the list rather than a property hidden on whichever element happens to be the row's root.
 */
function ListItemAnimationField(props: CustomFieldProps<UIInspectorData>) {
    const data = props.data;
    const current = getLiveListProps(data);
    const settings = normalizeUIPageAnimationSettings(current.itemAnimation);
    return (
        <PageAnimationEditor
            settings={settings}
            showExitBlocking={false}
            showChildTiming
            onChange={next =>
                patchListProps(data, {
                    // Back to defaults is back to having none, so a list nobody animated carries no
                    // record - the same rule an element's own animation follows.
                    itemAnimation: isDefaultUIPageAnimationSettings(next) ? null : next,
                })
            }
        />
    );
}

/**
 * The page this list is drawn on, or null for a list in a component definition.
 *
 * Read off the project's document: in a component editor the inspector's own document is a view of
 * the definition, where the list's surface is the editor's and no page at all. A component is drawn
 * on whichever page places it, so it has no one page's parameters to choose from.
 */
function listPageSurface(data: UIInspectorData): UIAppSurface | null {
    const document = data.documentService.getPageDocument();
    const surfaceId = findUIElementSurfaceId(document, data.element.id);
    const surface = surfaceId ? document.surfaces.find(item => item.id === surfaceId) : null;
    return surface?.kind === "appSurface" ? surface : null;
}

export function createListInspector(ctx: InspectorContext) {
    type D = UIInspectorData;
    const { t } = i18nStore.getTranslator();
    const { element, documentService } = ctx;

    const patch = (partial: Partial<ListWidgetProps>) => {
        const live = documentService.getDocument().elements[element.id] ?? element;
        documentService.updateElementProps(element.id, {
            ...live.props,
            ...partial,
        });
    };

    const patchScrollbar = (partial: Partial<UIListScrollbarProps>) => {
        const current = getListProps(documentService.getDocument().elements[element.id] ?? element);
        patch({
            scrollbar: {
                ...current.scrollbar,
                ...partial,
            },
        });
    };

    const patchScrollbarPart = (part: "trackStyle" | "thumbStyle", partial: Partial<UIListScrollbarPartStyle>) => {
        const current = getListProps(documentService.getDocument().elements[element.id] ?? element);
        patchScrollbar({
            [part]: {
                ...current.scrollbar[part],
                ...partial,
            },
        } as Partial<UIListScrollbarProps>);
    };

    const patchItemsBinding = (partial: Partial<UIListItemsBinding> | null) => {
        const current = getListProps(documentService.getDocument().elements[element.id] ?? element);
        if (partial === null) {
            patch({ itemsBinding: null });
            return;
        }
        const base = current.itemsBinding ?? { kind: "surfaceState" as const, key: "" };
        patch({ itemsBinding: { ...base, ...partial } as UIListItemsBinding });
    };

    return createPropertyEditorSchema<D>({
        id: `ui-inspector:nl.list:${element.id}`,
        title: element.name ?? t("widgets.list.title"),
        fields: [],
        tabs: [
            {
                id: "properties",
                title: t("widgets.tabs.properties"),
                fields: [
                    defineField<D, any>({
                        id: "section.content",
                        type: "section",
                        title: t("widgets.list.sectionContent"),
                        collapsible: true,
                        defaultCollapsed: false,
                        fields: [
                            defineField<D, any>({
                                id: "list.content",
                                type: "custom",
                                component: ListContentField,
                            }),
                            defineField<D, any>({
                                id: "list.keyField",
                                type: "select",
                                label: t("widgets.list.keyField"),
                                options: (d: D) => listKeyFieldOptions(d),
                                hidden: (d: D) => listStructFields(d).length === 0,
                                getValue: (d: D) => getLiveListProps(d).itemKeyFieldId ?? "",
                                setValue: (_d: D, v: string | number) =>
                                    patch({ itemKeyFieldId: String(v) || null }),
                            }),
                            defineField<D, any>({
                                id: "list.itemsBindingScope",
                                type: "select",
                                label: t("widgets.list.runtimeItems"),
                                options: [
                                    { value: "none", label: t("widgets.list.runtimeListContent") },
                                    { value: "surfaceState", label: t("widgets.list.runtimePageState") },
                                    { value: "globalState", label: t("widgets.list.runtimeAppState") },
                                    { value: "pageProp", label: t("widgets.list.runtimePageProps") },
                                ],
                                getValue: (d: D) => getLiveListProps(d).itemsBinding?.kind ?? "none",
                                setValue: (_d: D, v: string | number) => {
                                    if (v === "none") {
                                        patchItemsBinding(null);
                                    } else {
                                        patchItemsBinding({ kind: v as UIListItemsBinding["kind"] });
                                    }
                                },
                            }),
                            defineField<D, any>({
                                id: "list.itemsBindingKey",
                                type: "text",
                                label: t("widgets.list.stateKey"),
                                placeholder: t("widgets.list.stateKeyPlaceholder"),
                                hidden: (d: D) => {
                                    const binding = getLiveListProps(d).itemsBinding;
                                    return binding == null || binding.kind === "pageProp";
                                },
                                getValue: (d: D) => getLiveListProps(d).itemsBinding?.key ?? "",
                                setValue: (_d: D, v: string) => patchItemsBinding({ key: v }),
                            }),
                            // On a page, the parameters the page declares, picked rather than typed:
                            // the same names the nodes that open the page grow inputs for, so the
                            // list and whoever opens the page cannot spell one differently. A name
                            // the page does not declare stays listed, marked, so the field still
                            // shows what is stored.
                            defineField<D, any>({
                                id: "list.itemsBindingPageParam",
                                type: "select",
                                label: t("widgets.list.pageParam"),
                                hidden: (d: D) =>
                                    getLiveListProps(d).itemsBinding?.kind !== "pageProp" || listPageSurface(d) === null,
                                options: (d: D) => {
                                    const declared = getUIPageParams(listPageSurface(d)).map(param => ({
                                        value: param.name,
                                        label: param.name,
                                    }));
                                    const current = getLiveListProps(d).itemsBinding?.key ?? "";
                                    const stale = current && !declared.some(option => option.value === current)
                                        ? [{ value: current, label: current, secondaryLabel: t("widgets.list.pageParamUndeclared") }]
                                        : [];
                                    return [
                                        { value: "", label: declared.length > 0 ? t("common.none") : t("widgets.list.noPageParams") },
                                        ...declared,
                                        ...stale,
                                    ];
                                },
                                getValue: (d: D) => getLiveListProps(d).itemsBinding?.key ?? "",
                                setValue: (_d: D, v: string | number) => patchItemsBinding({ key: String(v) }),
                            }),
                            // In a component, typed: the page is whichever one places it. Its own
                            // label, because a page prop is named by whoever opened the page, and
                            // calling it a state key would send the author looking for a store.
                            defineField<D, any>({
                                id: "list.itemsBindingPropName",
                                type: "text",
                                label: t("widgets.list.propName"),
                                placeholder: t("widgets.list.propNamePlaceholder"),
                                hidden: (d: D) =>
                                    getLiveListProps(d).itemsBinding?.kind !== "pageProp" || listPageSurface(d) !== null,
                                getValue: (d: D) => getLiveListProps(d).itemsBinding?.key ?? "",
                                setValue: (_d: D, v: string) => patchItemsBinding({ key: v }),
                            }),
                            defineField<D, any>({
                                id: "list.placeholderCount",
                                type: "inlineRow",
                                gap: 8,
                                wrap: false,
                                label: t("widgets.list.placeholderCount"),
                                items: [
                                    {
                                        id: "list.placeholderCountInput",
                                        read: (d: D) => getLiveListProps(d).placeholderCount,
                                        className: "flex-1 min-w-0",
                                        render: ({ data, onSaving }: InlineRowItemContext<D>) => {
                                            const current = getLiveListProps(data);
                                            return (
                                                <NumericDraftEnhancedInput
                                                    committedDisplay={String(current.placeholderCount)}
                                                    draftResetKey={element.id}
                                                    onFiniteNumber={(v) => {
                                                        const clamped = Math.min(32, Math.max(1, Math.round(v)));
                                                        onSaving(true);
                                                        try {
                                                            patch({ placeholderCount: clamped });
                                                        } finally {
                                                            onSaving(false);
                                                        }
                                                    }}
                                                    inputMode="numeric"
                                                    type="number"
                                                    min={1}
                                                    max={32}
                                                />
                                            );
                                        },
                                    },
                                ],
                            }),
                        ],
                    }),
                    defineField<D, any>({
                        id: "section.list",
                        type: "section",
                        title: t("widgets.list.sectionLayout"),
                        fields: [
                            defineField<D, any>({
                                id: "list.layout.compact",
                                type: "custom",
                                component: ListLayoutField,
                            }),
                        ],
                    }),
                    defineField<D, any>({
                        id: "section.itemAnimation",
                        type: "section",
                        title: t("widgets.list.sectionItemAnimation"),
                        collapsible: true,
                        defaultCollapsed: true,
                        fields: [
                            defineField<D, any>({
                                id: "list.itemAnimation",
                                type: "custom",
                                component: ListItemAnimationField,
                            }),
                        ],
                    }),
                    defineField<D, any>({
                        id: "section.template",
                        type: "section",
                        title: t("widgets.list.sectionTemplate"),
                        fields: [
                            defineField<D, any>({
                                id: "list.template.compact",
                                type: "custom",
                                component: ListTemplateField,
                            }),
                        ],
                    }),
                    defineField<D, any>({
                        id: "section.scrollbar",
                        type: "section",
                        title: t("widgets.list.sectionScrollbar"),
                        collapsible: true,
                        defaultCollapsed: false,
                        fields: [
                            defineField<D, any>({
                                id: "list.scrollbar.compact",
                                type: "custom",
                                component: ListScrollbarField,
                            }),
                            defineField<D, any>({
                                id: "list.scrollbar.trackColor",
                                type: "colorPicker",
                                label: t("widgets.list.trackColor"),
                                displayMode: "icon-hex",
                                allowOpacity: false,
                                hidden: hasAuthoredScrollbarParts,
                                brandPalette: true,
                                getValue: (d: D) => parseColorValue(getLiveListProps(d).scrollbar.trackStyle.backgroundColor, { hex: "#FFFFFF", alpha: 1 }),
                                setValue: (_d: D, value: ColorValue) => patchScrollbarPart("trackStyle", { backgroundColor: serializeColorValue(value), fillType: "color", fillOpacity: 1 }),
                            }),
                            defineField<D, any>({
                                id: "list.scrollbar.trackImage",
                                type: "imageFill",
                                label: t("widgets.list.trackImage"),
                                hidden: hasAuthoredScrollbarParts,
                                getValue: (d: D) => getLiveListProps(d).scrollbar.trackStyle.imageFill ?? undefined,
                                setValue: (_d: D, value: ImageFill) => patchScrollbarPart("trackStyle", { imageFill: value, fillType: "image", fillOpacity: 1 }),
                            }),
                            defineField<D, any>({
                                id: "list.scrollbar.thumbColor",
                                type: "colorPicker",
                                label: t("widgets.list.thumbColor"),
                                displayMode: "icon-hex",
                                allowOpacity: false,
                                hidden: hasAuthoredScrollbarParts,
                                brandPalette: true,
                                getValue: (d: D) => parseColorValue(getLiveListProps(d).scrollbar.thumbStyle.backgroundColor, { hex: "#FFFFFF", alpha: 1 }),
                                setValue: (_d: D, value: ColorValue) => patchScrollbarPart("thumbStyle", { backgroundColor: serializeColorValue(value), fillType: "color", fillOpacity: 1 }),
                            }),
                            defineField<D, any>({
                                id: "list.scrollbar.thumbImage",
                                type: "imageFill",
                                label: t("widgets.list.thumbImage"),
                                hidden: hasAuthoredScrollbarParts,
                                getValue: (d: D) => getLiveListProps(d).scrollbar.thumbStyle.imageFill ?? undefined,
                                setValue: (_d: D, value: ImageFill) => patchScrollbarPart("thumbStyle", { imageFill: value, fillType: "image", fillOpacity: 1 }),
                            }),
                            defineField<D, any>({
                                id: "list.scrollbar.customize",
                                type: "custom",
                                component: ScrollbarCustomizeField,
                            }),
                        ],
                    }),
                    defineField<D, any>({
                        id: "section.effects",
                        type: "section",
                        title: t("widgets.list.sectionEffects"),
                        collapsible: true,
                        defaultCollapsed: true,
                        fields: [
                            defineField<D, any>({
                                id: "list.effects.panel",
                                type: "custom",
                                component: ListEffectsField,
                            }),
                        ],
                    }),
                ],
            },
            {
                id: "interaction",
                title: t("widgets.tabs.interaction"),
                fields: [
                    defineField<D, any>({
                        id: "interaction.blueprint.readonly",
                        type: "custom",
                        label: t("widgets.blueprint.controlLabel"),
                        component: ReadonlyBlueprintSection,
                    }),
                ],
            },
        ],
    });
}
