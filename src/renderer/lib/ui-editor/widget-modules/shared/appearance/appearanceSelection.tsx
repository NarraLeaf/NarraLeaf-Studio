import { createContext, useCallback, useContext } from "react";
import type { AppearanceModel, AppearanceVariant } from "@shared/types/ui-editor/appearance";
import type { MixedValue } from "@/lib/components/elements/mixedValue";
import type { SelectionTouch } from "@/apps/workspace/modules/properties/selectionWrite";
import { getRowValueForModuleEdit, type ModuleEditMode } from "./compact/appearanceModuleState";

type AppearanceSelection = {
    touch: SelectionTouch;
    /** The variant being edited, of the element the panel shows first and of each other one selected. */
    shown: AppearanceVariant;
    others: readonly AppearanceVariant[];
};

const AppearanceSelectionContext = createContext<AppearanceSelection | null>(null);
export const AppearanceSelectionProvider = AppearanceSelectionContext.Provider;

/** The variant of `model` that `variantId`, edited on another element, stands for: by id, or its default. */
export function counterpartVariant(model: AppearanceModel, variantId: string, isDefault: boolean): AppearanceVariant {
    const resting = model.variants.find(item => item.id === model.defaultVariantId) ?? model.variants[0];
    return isDefault ? resting : model.variants.find(item => item.id === variantId) ?? resting;
}

export type ReadMixedRows = (keys: string | readonly string[], mode: ModuleEditMode) => MixedValue | null;

/** Whether the selected elements hold any of `keys` differently, in the state being edited. */
export function useReadMixedRows(): ReadMixedRows {
    const selection = useContext(AppearanceSelectionContext);
    return useCallback((asked, mode) => {
        if (selection === null) {
            return null;
        }
        const keys = typeof asked === "string" ? [asked] : asked;
        const { shown, others, touch } = selection;
        const held = (variant: AppearanceVariant) =>
            JSON.stringify(keys.map(key => getRowValueForModuleEdit(variant, key, mode) ?? null));
        const first = held(shown);
        if (others.every(variant => held(variant) === first)) {
            return null;
        }
        const state = mode === "default" ? null : mode;
        return { touch: () => touch.set({ kind: "rows", variantId: shown.id, keys, state }) };
    }, [selection]);
}
