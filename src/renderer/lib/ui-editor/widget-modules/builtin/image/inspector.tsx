import type { UIElement } from "@shared/types/ui-editor/document";
import { useLayoutEffect } from "react";
import type { CustomFieldProps } from "@/apps/workspace/modules/properties/framework/types";
import { createPropertyEditorSchema, defineField } from "@/apps/workspace/modules/properties/framework";
import type { AppearanceModel } from "@shared/types/ui-editor/appearance";
import { isAppearanceModel } from "@shared/types/ui-editor/appearance";
import type { InspectorContext, UIInspectorData } from "@/lib/ui-editor/widget-modules/types";
import { AppearanceAuthoringPanel } from "@/lib/ui-editor/widget-modules/shared/appearance/AppearanceAuthoringPanel";
import {
    createInitialImageAppearance,
    ensureImageAppearanceHasAllKeys,
    isUsableAppearanceModel,
} from "@/lib/ui-editor/widget-modules/shared/appearance/initialAppearanceModel";
import { ReadonlyBlueprintSection } from "@/lib/ui-editor/widget-modules/shared/blueprint/ReadonlyBlueprintSection";
import { createListItemFieldBindingField } from "@/lib/ui-editor/widget-modules/shared/blueprint/BlueprintValueField";
import { i18nStore } from "@/lib/i18n";
import { getRectangleLikeProps } from "@/lib/ui-editor/widget-modules/shared/chrome/rectangleHelpers";

/** The appearance an element of this kind is edited by: its own, with every property it can have. */
function appearanceOfImage(element: UIElement): AppearanceModel {
    const own = (element.props as { appearance?: AppearanceModel | null } | undefined)?.appearance;
    return isUsableAppearanceModel(own) ? ensureImageAppearanceHasAllKeys(own, element) : createInitialImageAppearance(getRectangleLikeProps(element));
}

/** Module-level so FieldRenderer keeps a stable component identity across schema rebuilds (preserves variant selection). */
function ImageAppearanceField(props: CustomFieldProps<UIInspectorData>) {
    const rawAppearance = (props.data.element.props as { appearance?: unknown } | undefined)?.appearance;
    const appearance: AppearanceModel | null | undefined = isAppearanceModel(rawAppearance)
        ? rawAppearance
        : undefined;
    const { documentService } = props.data;
    const element = props.data.element;

    // Deferred while read-only, and creates the model when the element has none - see
    // `ContainerAppearanceField` for both, and for why service-authored elements arrive without one.
    useLayoutEffect(() => {
        if (props.readOnly) {
            return;
        }
        const next = isUsableAppearanceModel(appearance)
            ? ensureImageAppearanceHasAllKeys(appearance, element)
            : createInitialImageAppearance(getRectangleLikeProps(element));
        if (next !== appearance) {
            documentService.updateElementProps(element.id, {
                appearance: next,
            }, { skipHistory: true });
        }
    }, [appearance, documentService, element, props.readOnly]);

    const panelAppearance = isUsableAppearanceModel(appearance)
        ? appearance
        : createInitialImageAppearance(getRectangleLikeProps(element));

    return (
        <AppearanceAuthoringPanel
            appearanceOf={appearanceOfImage}
            key={element.id}
            kind="image"
            appearance={panelAppearance}
            onReplace={next => {
                documentService.updateElementProps(element.id, {
                    appearance: next,
                });
            }}
            inspectorData={props.data}
            draftResetKey={element.id}
            readOnly={props.readOnly}
        />
    );
}

const ImageListItemFieldBinding = createListItemFieldBindingField({
    propPath: "imageFill.assetId",
    valueType: "string",
});

export function createImageInspector(ctx: InspectorContext) {
    type D = UIInspectorData;
    const { t } = i18nStore.getTranslator();
    const { element } = ctx;

    return createPropertyEditorSchema<D>({
        id: `ui-inspector:nl.image:${element.id}`,
        title: element.name ?? t("widgets.image.title"),
        fields: [],
        tabs: [
            {
                id: "properties",
                title: t("widgets.tabs.properties"),
                fields: [
                    // Only renders inside a list item template, where a picture that differs per row
                    // is the point of the widget being there at all.
                    defineField<D, any>({
                        id: "image.listItemField",
                        type: "custom",
                        component: ImageListItemFieldBinding,
                    }),
                    defineField<D, any>({
                        id: "section.appearanceAuthoring",
                        type: "section",
                        title: t("widgets.appearance.title"),
                        collapsible: true,
                        defaultCollapsed: true,
                        helpText: t("widgets.appearance.modulesHelp"),
                        fields: [
                            defineField<D, any>({
                                id: "image.appearance.panel",
                                type: "custom",
                                component: ImageAppearanceField,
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
