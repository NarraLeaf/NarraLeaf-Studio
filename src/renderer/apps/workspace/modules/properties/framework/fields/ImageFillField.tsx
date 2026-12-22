import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { AssetSelector } from "@/apps/workspace/modules/assets/components/AssetSelector";
import { useAssetSetPickerSource } from "@/apps/workspace/modules/assets/state/useAssetSetPickerSource";
import { Select } from "@/lib/components/elements/Select";
import { Input } from "@/lib/components/elements/Input";
import { useFloatingLayer, useHostWindow } from "@/lib/components/layout";
import { useTranslation } from "@/lib/i18n";
import { Services } from "@/lib/workspace/services/services";
import { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";
import { useWorkspace } from "@/apps/workspace/context";
import { AssetType } from "@/lib/workspace/services/assets/assetTypes";
import { FieldLayout } from "./FieldLayout";
import type { UIInspectorData } from "@/lib/ui-editor/widget-modules/types";
import {
    normalizeImageFillSlice,
    suggestNineSlice,
    type ImageFill,
    type ImageFillMode,
    type ImageFillSlice,
} from "@shared/types/ui-editor/imageFill";
import type { ImageFillFieldDefinition } from "../types";
import { useAssetObjectUrl } from "@/lib/workspace/hooks/useAssetObjectUrl";
import { useAssetFieldNotice } from "@/lib/workspace/hooks/useAssetFieldNotice";
import type { Asset } from "@/lib/workspace/services/assets/types";
import { computeCoverCropPlacement } from "@/lib/ui-editor/widget-modules/shared/chrome/rectangleHelpers";
import { isDeferredWriteAllowed, useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";

const PANEL_WIDTH = 360;
const PANEL_SPACING = 12;
const PANEL_MIN_MARGIN = 12;
const DEFAULT_FILL_MODE: ImageFillMode = "cover";

/**
 * The picture's size inside the panel preview (a 4:3 box the panel's width, less its padding and an
 * 8px inset), fitted whole so the cut lines drawn over it land where the cut is.
 */
function nineSlicePreviewSize(width: number, height: number): { width: number; height: number } {
    const boxWidth = PANEL_WIDTH - 32 - 16;
    const boxHeight = ((PANEL_WIDTH - 32) * 3) / 4 - 16;
    const scale = Math.min(boxWidth / width, boxHeight / height);
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

interface PanelPosition {
    top: number;
    left: number;
}
import { MixedValueScope, useMixedValue, type MixedValue } from "@/lib/components/elements/mixedValue";

interface ImageFillFieldProps<TData extends UIInspectorData = UIInspectorData> {
    field: ImageFillFieldDefinition<TData>;
    data: TData;
    onSaving: (saving: boolean) => void;
    /** Set when the selected elements hold it differently. Absent: what the scope says. */
    mixed?: MixedValue | null;
}

export function ImageFillField<TData extends UIInspectorData>({
    field,
    data,
    onSaving,
    mixed: ownMixed,
}: ImageFillFieldProps<TData>) {
    const { t } = useTranslation();
    const mixed = useMixedValue(ownMixed);
    const { context, isInitialized } = useWorkspace();
    const { frozen } = useFreezeGuard();
    const MODE_OPTIONS = useMemo<{ value: ImageFillMode; label: string }[]>(
        () => [
            { value: "cover", label: t("properties.imageFill.mode.cover") },
            { value: "contain", label: t("properties.imageFill.mode.contain") },
            { value: "stretch", label: t("properties.imageFill.mode.stretch") },
            { value: "crop", label: t("properties.imageFill.mode.crop") },
            { value: "tile", label: t("properties.imageFill.mode.tile") },
            { value: "nineSlice", label: t("properties.imageFill.mode.nineSlice") },
        ],
        [t],
    );
    const stateService =
        context?.services.get<UIEditorStateService>(Services.UIEditorState) ?? null;
    const selection = stateService?.getSelection();
    const surfaceId = selection?.type === "element" ? selection.data?.surfaceId ?? null : null;
    const element = data.element;
    const layout = element.layout;

    const rawFill = field.getValue(data);
    const allowedModes = field.allowedFillModes;
    const normalizedFill: ImageFill = useMemo(() => {
        const base: ImageFill = {
            mode: rawFill?.mode ?? DEFAULT_FILL_MODE,
            assetId: rawFill?.assetId ?? null,
            cropPlacement: rawFill?.cropPlacement,
            ...(rawFill?.slice ? { slice: rawFill.slice } : {}),
        };
        if (allowedModes?.length && !allowedModes.includes(base.mode)) {
            return { ...base, mode: allowedModes[0] };
        }
        return base;
    }, [allowedModes, rawFill]);

    const modeOptionsForUi = useMemo(() => {
        if (!allowedModes?.length) {
            return MODE_OPTIONS;
        }
        return MODE_OPTIONS.filter(option => allowedModes.includes(option.value));
    }, [allowedModes, MODE_OPTIONS]);

    const { url, metadata, loading, error: assetResolveError } = useAssetObjectUrl(normalizedFill.assetId ?? null);
    const assetNotice = useAssetFieldNotice(normalizedFill.assetId, Boolean(assetResolveError));
    // A widget's fill may be answered by a set. The build writes the answer onto the element that
    // holds this fill, so the shipped game resolves it at the widget rather than through a
    // project-wide table - see `@shared/build/uiAssetSets`.
    const { virtualGroups, resolveAssetPreviewUrl } = useAssetSetPickerSource({
        context,
        isInitialized,
        assetType: AssetType.Image,
        enabled: true,
    });
    const [isOpen, setIsOpen] = useState(false);
    const [selectorOpen, setSelectorOpen] = useState(false);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const previewRef = useRef<HTMLButtonElement | null>(null);
    const panelRef = useRef<HTMLDivElement | null>(null);
    const [panelPosition, setPanelPosition] = useState<PanelPosition>({ top: 0, left: 0 });
    // The window this field is drawn in - the renderer's own, or a detached editor's. The panel is
    // portalled into it, measured against it, and dismissed by presses in it.
    const hostWindow = useHostWindow();

    const applyValue = useCallback(
        async (next: ImageFill) => {
            onSaving(true);
            try {
                await field.setValue(data, next);
            } finally {
                onSaving(false);
            }
        },
        [data, field, onSaving],
    );

    const handleModeChange = useCallback(
        (value: string | number | undefined) => {
            if (!value) {
                return;
            }
            const nextMode = value as ImageFillMode;
            const override = stateService?.getInteractionOverride();
            if (
                nextMode !== "crop" &&
                override?.kind === "imageCrop" &&
                override.elementId === element.id &&
                (!surfaceId || override.surfaceId === surfaceId)
            ) {
                stateService?.setInteractionOverride(null);
            }
            // A nine-slice fill starts from a cut that fits the picture, rather than a fixed number
            // that is a sliver on a large frame and swallows a small one.
            const slice = nextMode === "nineSlice" && !normalizedFill.slice
                ? suggestNineSlice(metadata?.metadata.width ?? 0, metadata?.metadata.height ?? 0)
                : normalizedFill.slice;
            void applyValue({
                ...normalizedFill,
                mode: nextMode,
                ...(slice ? { slice } : {}),
            });
        },
        [applyValue, element.id, metadata, normalizedFill, stateService, surfaceId],
    );

    const slice = normalizeImageFillSlice(normalizedFill.slice);
    const handleSliceChange = useCallback(
        (edge: keyof ImageFillSlice, raw: string) => {
            const value = Number(raw);
            if (!Number.isFinite(value) || value < 0) {
                return;
            }
            void applyValue({
                ...normalizedFill,
                slice: { ...normalizeImageFillSlice(normalizedFill.slice), [edge]: Math.round(value) },
            });
        },
        [applyValue, normalizedFill],
    );
    const imageWidth = metadata?.metadata.width ?? 0;
    const imageHeight = metadata?.metadata.height ?? 0;

    const computeCropPlacement = useCallback(() => {
        const imageWidth = metadata?.metadata.width ?? 0;
        const imageHeight = metadata?.metadata.height ?? 0;
        const elementWidth = Math.max(1, Math.abs(layout.width));
        const elementHeight = Math.max(1, Math.abs(layout.height));
        if (elementWidth === 0 || elementHeight === 0 || imageWidth === 0 || imageHeight === 0) {
            return null;
        }
        return computeCoverCropPlacement({
            imageWidth,
            imageHeight,
            containerWidth: elementWidth,
            containerHeight: elementHeight,
        });
    }, [layout.height, layout.width, metadata]);

    /**
     * Bake a starting crop placement for an image that has none, so the crop handles have something
     * to grab. Nobody asked for this write - it fires because the element was shown in the inspector -
     * so a freeze DEFERS it rather than refusing it: merely selecting a cropped element on a frozen
     * project raised the "nothing is being saved" complaint about the freeze's own bookkeeping.
     *
     * `frozen` is an input of the effect, so the bake lands the moment the workspace is writable
     * again; the placement is derived from the image and the element box, so whatever was missing
     * still is.
     */
    useEffect(() => {
        if (!isDeferredWriteAllowed(frozen)) {
            return;
        }
        if (normalizedFill.mode !== "crop" || !normalizedFill.assetId || normalizedFill.cropPlacement) {
            return;
        }
        const placement = computeCropPlacement();
        if (!placement) {
            return;
        }
        void applyValue({
            ...normalizedFill,
            cropPlacement: placement,
        });
    }, [
        applyValue,
        computeCropPlacement,
        frozen,
        layout.height,
        layout.width,
        metadata,
        normalizedFill.assetId,
        normalizedFill.cropPlacement,
        normalizedFill.mode,
    ]);

    // The mode this effect last saw, so that it can tell "the mode just changed away from crop" from
    // "the mode is not crop". Crop editing is entered on a fill in any mode - it writes nothing until
    // the picture is dragged - so only a change of mode while editing ends it.
    const lastSeenModeRef = useRef(normalizedFill.mode);
    useEffect(() => {
        if (!stateService) {
            return;
        }
        const modeChanged = lastSeenModeRef.current !== normalizedFill.mode;
        lastSeenModeRef.current = normalizedFill.mode;
        const override = stateService.getInteractionOverride();
        const isElementSelected =
            selection?.type === "element" && selection.data?.elementIds.includes(element.id);
        const cropAllowed = !allowedModes?.length || allowedModes.includes("crop");
        if (
            modeChanged &&
            normalizedFill.mode !== "crop" &&
            override?.kind === "imageCrop" &&
            override.elementId === element.id &&
            (!surfaceId || override.surfaceId === surfaceId)
        ) {
            stateService.setInteractionOverride(null);
            return;
        }
        if (isOpen && normalizedFill.mode === "crop" && cropAllowed && surfaceId && isElementSelected) {
            stateService.setInteractionOverride({
                kind: "imageCrop",
                surfaceId,
                elementId: element.id,
                source: "imageFillPopover",
            });
            return;
        }
        if (override?.kind === "imageCrop" && override.source === "imageFillPopover") {
            stateService.setInteractionOverride(null);
        }
    }, [allowedModes, element.id, normalizedFill.mode, isOpen, selection, surfaceId, stateService]);

    useEffect(() => {
        return () => {
            if (!stateService) {
                return;
            }
            const o = stateService.getInteractionOverride();
            if (o?.kind === "imageCrop" && o.source === "imageFillPopover") {
                stateService.setInteractionOverride(null);
            }
        };
    }, [stateService]);

    useEffect(() => {
        if (!isOpen) {
            setSelectorOpen(false);
        }
    }, [isOpen]);

    // Focus moves onto the panel when it opens, Escape closes it - only it: the mode menu and the
    // image picker opened from it close first, and the inspector it was portalled out of never hears
    // the key - and closing gives focus back to the field.
    //
    // Escape only, rather than a popover that closes when focus leaves it: in crop mode the crop is
    // dragged on the canvas while this panel stays open beside it, so focus going to the canvas is
    // part of using the panel, not leaving it.
    useFloatingLayer({
        open: isOpen,
        onClose: () => setIsOpen(false),
        panelRef,
        ownerRefs: [triggerRef],
        scope: "none",
    });

    // A press anywhere but the panel and the field puts the panel away - except in crop mode, for the
    // reason above, and while the image picker opened from it is up, which is drawn outside it.
    const keepOpenOnOutsidePressRef = useRef(false);
    keepOpenOnOutsidePressRef.current = normalizedFill.mode === "crop" || selectorOpen;
    useEffect(() => {
        if (!isOpen) {
            return;
        }
        const doc = hostWindow.document;
        const onPointerDown = (event: MouseEvent) => {
            const target = event.target as Node | null;
            if (keepOpenOnOutsidePressRef.current
                || panelRef.current?.contains(target)
                || triggerRef.current?.contains(target)) {
                return;
            }
            setIsOpen(false);
        };
        doc.addEventListener("mousedown", onPointerDown, true);
        return () => doc.removeEventListener("mousedown", onPointerDown, true);
    }, [hostWindow, isOpen]);

    const handlePanelPosition = useCallback(() => {
        if (!triggerRef.current) {
            return;
        }
        const rect = triggerRef.current.getBoundingClientRect();
        const viewportWidth = hostWindow.innerWidth;
        const viewportHeight = hostWindow.innerHeight;
        const panelHeight = panelRef.current?.offsetHeight ?? 360;

        const left = Math.min(
            Math.max(rect.left, PANEL_MIN_MARGIN),
            viewportWidth - PANEL_WIDTH - PANEL_MIN_MARGIN,
        );

        const topBelow = rect.bottom + PANEL_SPACING;
        const topAbove = rect.top - PANEL_SPACING - panelHeight;
        let top = topBelow;

        if (top + panelHeight > viewportHeight - PANEL_MIN_MARGIN && topAbove >= PANEL_MIN_MARGIN) {
            top = topAbove;
        } else {
            top = Math.min(
                Math.max(top, PANEL_MIN_MARGIN),
                viewportHeight - panelHeight - PANEL_MIN_MARGIN,
            );
        }

        setPanelPosition({ top, left });
    }, [hostWindow]);

    useLayoutEffect(() => {
        if (!isOpen) {
            return;
        }
        handlePanelPosition();
        const reposition = () => handlePanelPosition();
        hostWindow.addEventListener("resize", reposition);
        hostWindow.addEventListener("scroll", reposition, { passive: true });
        return () => {
            hostWindow.removeEventListener("resize", reposition);
            hostWindow.removeEventListener("scroll", reposition);
        };
    }, [handlePanelPosition, hostWindow, isOpen]);

    const panelModeLabel = useMemo(
        () =>
            modeOptionsForUi.find(option => option.value === normalizedFill.mode)?.label ??
            normalizedFill.mode,
        [modeOptionsForUi, normalizedFill.mode],
    );
    const panelTitle = field.label?.trim() ? field.label : t("properties.imageFill.title");
    const previewLabel = mixed ? t("properties.layout.mixed") : normalizedFill.assetId ? t("properties.imageFill.imageSelected") : t("properties.imageFill.noImage");

    const togglePanel = useCallback(() => {
        setIsOpen(true);
    }, []);

    const handleSelectImage = useCallback(
        (assets: Asset[]) => {
            const selected = assets[0];
            if (!selected) {
                return;
            }
            if (selected.id === normalizedFill.assetId) {
                // The first element's own picture, chosen for the ones that have another.
                mixed?.touch();
            }
            void applyValue({
                ...normalizedFill,
                assetId: selected.id,
            });
            setSelectorOpen(false);
        },
        [applyValue, mixed, normalizedFill],
    );

    const panelContent =
        typeof document !== "undefined" && isOpen
            ? createPortal(
                  <div
                      ref={panelRef}
                      className="fixed z-50 rounded-2xl border border-edge-strong bg-surface-overlay shadow-2xl p-4 text-fg"
                      style={{
                          top: panelPosition.top,
                          left: panelPosition.left,
                          width: PANEL_WIDTH,
                      }}
                  >
                      <div className="flex items-center justify-between mb-3">
                          <span className="text-sm font-semibold">{panelTitle}</span>
                          <button
                              type="button"
                              onClick={() => setIsOpen(false)}
                              className="p-1 rounded-full hover:bg-fill"
                              aria-label={t("properties.imageFill.close")}
                          >
                              <X className="w-4 h-4" />
                          </button>
                      </div>

                      <div className="space-y-3">
                          <div>
                              <span className="text-xs text-fg-muted">{t("properties.imageFill.modeLabel")}</span>
                              <Select
                                  options={modeOptionsForUi.map(option => ({ value: option.value, label: option.label }))}
                                  value={normalizedFill.mode}
                                  onChange={handleModeChange}
                                  fullWidth
                                  size="md"
                                  className="mt-1"
                                  placeholder={t("properties.imageFill.selectMode")}
                              />
                          </div>

                          {normalizedFill.mode === "nineSlice" && (
                              <div data-image-fill-nine-slice="">
                                  <span className="text-xs text-fg-muted">{t("properties.imageFill.slice.label")}</span>
                                  <div className="mt-1 grid grid-cols-4 gap-2">
                                      {(["top", "right", "bottom", "left"] as const).map(edge => (
                                          <label key={edge} className="min-w-0">
                                              <span className="block text-2xs text-fg-subtle">{t(`properties.imageFill.slice.${edge}`)}</span>
                                              <Input
                                                  type="number"
                                                  min={0}
                                                  step={1}
                                                  size="sm"
                                                  value={String(slice[edge])}
                                                  onChange={event => handleSliceChange(edge, event.target.value)}
                                                  aria-label={t(`properties.imageFill.slice.${edge}`)}
                                              />
                                          </label>
                                      ))}
                                  </div>
                              </div>
                          )}

                          <div>
                              <span className="text-xs text-fg-muted">{t("properties.preview")}</span>
                              <button
                                  ref={previewRef}
                                  type="button"
                                  onClick={() => setSelectorOpen(true)}
                                  className="relative mt-2 w-full aspect-[4/3] rounded-xl border border-edge bg-surface overflow-hidden focus:outline-none"
                              >
                                  {url && normalizedFill.mode === "nineSlice" && imageWidth > 0 && imageHeight > 0 ? (
                                      <div className="absolute inset-2 flex items-center justify-center">
                                          <div className="relative" style={nineSlicePreviewSize(imageWidth, imageHeight)}>
                                              <img
                                                  src={url}
                                                  alt={t("properties.imageFill.previewAlt")}
                                                  className="absolute inset-0 h-full w-full"
                                                  draggable={false}
                                              />
                                              {/* The cut lines, where the corners end and the stretched parts begin. */}
                                              <span className="absolute inset-x-0 border-t border-dashed border-primary" style={{ top: `${(slice.top / imageHeight) * 100}%` }} />
                                              <span className="absolute inset-x-0 border-t border-dashed border-primary" style={{ bottom: `${(slice.bottom / imageHeight) * 100}%` }} />
                                              <span className="absolute inset-y-0 border-l border-dashed border-primary" style={{ left: `${(slice.left / imageWidth) * 100}%` }} />
                                              <span className="absolute inset-y-0 border-l border-dashed border-primary" style={{ right: `${(slice.right / imageWidth) * 100}%` }} />
                                          </div>
                                      </div>
                                  ) : url ? (
                                      <img
                                          src={url}
                                          alt={t("properties.imageFill.previewAlt")}
                                          className="absolute inset-0 h-full w-full object-cover"
                                          draggable={false}
                                      />
                                  ) : (
                                      <div className="flex h-full w-full flex-col items-center justify-center text-xs text-fg-subtle">
                                          <span className="font-semibold">{t("properties.imageFill.selectImage")}</span>
                                          <span>{t("properties.imageFill.selectHint")}</span>
                                      </div>
                                  )}
                                  {loading && (
                                      <div className="absolute inset-0 flex items-center justify-center bg-black/30 text-xs text-white">
                                          {t("common.loading")}
                                      </div>
                                  )}
                                  <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 text-2xs tracking-[0.3em] text-white transition hover:opacity-100">
                                      {t("properties.imageFill.changeImage")}
                                  </div>
                              </button>
                              <div className="mt-2 flex items-center justify-between text-xs text-fg-muted">
                                  <span>{previewLabel}</span>
                                  <span>{panelModeLabel}</span>
                              </div>
                          </div>
                      </div>
                  </div>,
                  hostWindow.document.body,
              )
            : null;

    const previewFallback = (
        <div className="flex h-28 w-full items-center justify-center rounded-lg border border-edge bg-surface text-xs text-fg-subtle">
            {previewLabel}
        </div>
    );

    return (
        <>
            <FieldLayout field={field}>
                <button
                    type="button"
                    ref={triggerRef}
                    onClick={togglePanel}
                    className="w-full text-left"
                >
                    <div className="rounded-xl border border-edge bg-surface p-3 space-y-2">
                        {url && !mixed ? (
                            <img
                                src={url}
                                alt={t("properties.imageFill.previewAlt")}
                                className="h-28 w-full rounded-lg object-cover"
                                draggable={false}
                            />
                        ) : (
                            previewFallback
                        )}
                        <div className="flex items-center justify-between text-xs text-fg-muted">
                            <span>{previewLabel}</span>
                            <span className="tracking-[0.2em]">{panelModeLabel}</span>
                        </div>
                        <div className="text-2xs text-fg-subtle">{t("properties.imageFill.openEditor")}</div>
                    </div>
                </button>
            </FieldLayout>
            {assetNotice ? (
                <p className="mt-1 text-2xs text-warning leading-snug">
                    {assetNotice}
                </p>
            ) : null}

            <MixedValueScope value={null}>{panelContent}</MixedValueScope>

            <AssetSelector
                visible={selectorOpen}
                assetType={AssetType.Image}
                onClose={() => setSelectorOpen(false)}
                onConfirm={handleSelectImage}
                selectedIds={normalizedFill.assetId ? [normalizedFill.assetId] : []}
                anchorRef={previewRef}
                title={t("properties.imageFill.selectFillImage")}
                multiple={false}
                {...(virtualGroups ? { virtualGroups, resolveAssetPreviewUrl } : {})}
            />
        </>
    );
}
