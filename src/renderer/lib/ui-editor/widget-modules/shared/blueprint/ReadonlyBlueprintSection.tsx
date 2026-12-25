import { useMemo } from "react";
import type { CustomFieldProps } from "@/apps/workspace/modules/properties/framework/types";
import { selfReadOnly } from "@/apps/workspace/modules/properties/framework/fields/fieldReadOnlyStrategy";
import { blueprintEntryContextMenu } from "@/apps/workspace/modules/blueprint-lite/hooks/blueprintEntryGesture";
import { useOpenBlueprintTarget, type BlueprintOpenOptions } from "@/apps/workspace/modules/blueprint-lite/hooks/useOpenBlueprintTarget";
import { useBlueprintDocumentRevision } from "@/apps/workspace/modules/blueprint-lite/hooks/useBlueprintDocumentRevision";
import { useWorkspace } from "@/apps/workspace/context";
import { Services } from "@/lib/workspace/services/services";
import type { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import type { BlueprintNodeCatalogService } from "@/lib/workspace/services/ui-editor/BlueprintNodeCatalogService";
import type { UIInspectorData } from "@/lib/ui-editor/widget-modules/types";
import { ownerLabelKey } from "@shared/types/ui-editor/ownerLabels";
import { BlueprintLayerPreview, resolveFirstBlueprintLayerPreview } from "./BlueprintLayerPreview";
import { useReadonlyBlueprintSummary } from "./useReadonlyBlueprintSummary";
import { parseComponentEditorSurfaceId } from "@/apps/workspace/modules/ui-editor/editors/componentEditorAdapter";
import { useTranslation } from "@/lib/i18n";

/**
 * Shared properties-panel block: single widget blueprint preview + entry to the Blueprint editor.
 *
 * {@link selfReadOnly} because everything in it reads: a preview of the first layer, a count of the
 * bindings that are broken, and a way into the blueprint editor - which enforces the freeze itself
 * (`BlueprintFlowCanvas` drops its node gestures and greys its member-tree actions). Measured before
 * this: a frozen workspace could select an element and not open its blueprint, because the
 * framework's `<fieldset disabled>` clamp reaches every `<button>` under a `custom` field.
 */
export const ReadonlyBlueprintSection = selfReadOnly(function ReadonlyBlueprintSection({
    data,
}: CustomFieldProps<UIInspectorData>) {
    const { t } = useTranslation();
    const { context, isInitialized } = useWorkspace();
    const surfaceId = data.surfaceId;
    const componentId = parseComponentEditorSurfaceId(surfaceId);
    const element = data.element;
    const summary = useReadonlyBlueprintSummary(null, surfaceId, element);
    const blueprintRevision = useBlueprintDocumentRevision();
    const openBlueprint = useOpenBlueprintTarget();
    const localBp =
        isInitialized && context ? context.services.get<LocalBlueprintService>(Services.LocalBlueprint) : null;
    const nodeCatalog =
        isInitialized && context ? context.services.get<BlueprintNodeCatalogService>(Services.BlueprintNodeCatalog) : null;
    const previewModel = useMemo(
        () => resolveFirstBlueprintLayerPreview(localBp, nodeCatalog, summary.blueprintId),
        [localBp, nodeCatalog, summary.blueprintId, blueprintRevision],
    );

    const openEntry = (options?: BlueprintOpenOptions) => {
        if (!summary.blueprintId || !surfaceId) {
            return;
        }
        openBlueprint({
            blueprintId: summary.blueprintId,
            ownerKind: componentId ? "componentWidgetMain" : "widgetMain",
            surfaceId,
            componentId: componentId ?? undefined,
            elementId: element.id,
            title: `${t(ownerLabelKey("widgetMain"))} - ${element.name ?? element.type}`,
        }, options);
    };

    const canOpenEntry = summary.hasWidgetMain && Boolean(summary.blueprintId);

    return (
        <div className="rounded-lg border border-edge bg-surface px-3 py-3 space-y-2">
            <button
                type="button"
                data-tour="blueprint-entry"
                data-blueprint-surface-id={surfaceId}
                data-blueprint-element-id={element.id}
                className="block w-full rounded-md text-left outline-none disabled:cursor-default"
                disabled={!canOpenEntry}
                onClick={() => openEntry()}
                onContextMenu={blueprintEntryContextMenu(openEntry)}
                data-tip={canOpenEntry ? t("blueprint.entry.openInWindow") : undefined}
                aria-label={canOpenEntry ? t("widgetChrome.blueprint.openControlBlueprint") : t("widgetChrome.blueprint.noBlueprintForControl")}
            >
                <BlueprintLayerPreview model={previewModel} />
            </button>
        </div>
    );
});
