import { translate } from "@/lib/i18n";
import type { DockerBarContext, DockerBarItem } from "@/lib/ui-editor/widget-modules/types";
import { IMAGE_FILL_MODES, suggestNineSlice, type ImageFill, type ImageFillMode } from "@shared/types/ui-editor/imageFill";
import type { AppearanceModel } from "@shared/types/ui-editor/appearance";
import { isAppearanceModel } from "@shared/types/ui-editor/appearance";
import { createRectangleDockerBarItems } from "@/lib/ui-editor/widget-modules/shared/chrome/rectangleDockerBar";
import { getRectangleLikeProps, normalizeImageFill } from "@/lib/ui-editor/widget-modules/shared/chrome/rectangleHelpers";
import { buildImageFillPropsUpdate } from "@/lib/ui-editor/widget-modules/shared/chrome/imageFillProps";
import { resolveImageRectangleLike } from "@/lib/ui-editor/runtime/appearance/AppearanceResolver";
import { DEFAULT_SYSTEM_INTERACTION_SIGNALS } from "@/lib/ui-editor/runtime/appearance/SystemInteractionState";

const FIT_OPTION_VALUES: readonly ImageFillMode[] = IMAGE_FILL_MODES;

const FIT_OPTION_LABEL_KEYS = {
    cover: "widgetChrome.dockerItems.cover",
    contain: "widgetChrome.dockerItems.contain",
    stretch: "widgetChrome.dockerItems.stretch",
    crop: "widgetChrome.dockerItems.crop",
    tile: "widgetChrome.dockerItems.tile",
    nineSlice: "widgetChrome.dockerItems.nineSlice",
} as const;

const DEFAULT_APPEARANCE_RESOLVE_CONTEXT = {
    variantOverrideId: null,
    signals: DEFAULT_SYSTEM_INTERACTION_SIGNALS,
};

export function createImageDockerBarItems(ctx: DockerBarContext): DockerBarItem[] {
    const { element, documentService, stateService, surfaceId } = ctx;
    const rectItems = createRectangleDockerBarItems(ctx, { resolveProps: getRectangleLikeProps });
    const rawAppearance = (element.props as { appearance?: unknown } | undefined)?.appearance;
    const appearance: AppearanceModel | undefined = isAppearanceModel(rawAppearance) ? rawAppearance : undefined;
    const props = resolveImageRectangleLike(element, appearance, DEFAULT_APPEARANCE_RESOLVE_CONTEXT);
    const fill = normalizeImageFill(props);
    const mode = fill?.mode ?? "cover";
    if (fill?.assetId && !fill.slice) {
        // Asked for now so that it is known when Nine-slice is chosen below.
        ctx.imageSize?.(fill.assetId);
    }

    const fitRow: DockerBarItem[] = [
        {
            kind: "select",
            id: "docker-image-fill-mode",
            label: translate("widgetChrome.dockerItems.fit"),
            tooltip: translate("widgetChrome.dockerItems.fitHint"),
            value: mode,
            options: FIT_OPTION_VALUES.map(value => ({
                value,
                label: translate(FIT_OPTION_LABEL_KEYS[value]),
            })),
            onChange: (value: string | number) => {
                const nextMode = String(value) as ImageFillMode;
                const liveElement = documentService.getDocument().elements[element.id] ?? element;
                const rawAppearance = (liveElement.props as { appearance?: unknown } | undefined)?.appearance;
                const appearance: AppearanceModel | undefined =
                    isAppearanceModel(rawAppearance) ? rawAppearance : undefined;
                const currentProps = resolveImageRectangleLike(
                    liveElement,
                    appearance,
                    DEFAULT_APPEARANCE_RESOLVE_CONTEXT
                );
                const currentFill = normalizeImageFill(currentProps);
                const nextImageFill: ImageFill = {
                    ...currentFill,
                    mode: nextMode,
                    assetId: currentFill?.assetId ?? null,
                    cropPlacement: currentFill?.cropPlacement,
                };
                if (nextMode === "nineSlice" && currentFill?.assetId && !currentFill.slice) {
                    // The cut the properties panel starts from, so both ways in give the same frame.
                    const size = ctx.imageSize?.(currentFill.assetId);
                    nextImageFill.slice = suggestNineSlice(size?.width ?? 0, size?.height ?? 0);
                }

                documentService.updateElementProps(liveElement.id, buildImageFillPropsUpdate(liveElement, nextImageFill));
                const override = stateService?.getInteractionOverride();
                if (
                    nextMode !== "crop" &&
                    override?.kind === "imageCrop" &&
                    override.elementId === liveElement.id &&
                    (!surfaceId || override.surfaceId === surfaceId)
                ) {
                    stateService?.setInteractionOverride(null);
                }
            },
        },
        {
            kind: "separator",
            id: "docker-image-sep-fit",
        },
    ];

    return [...fitRow, ...rectItems];
}
