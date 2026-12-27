import { useCallback } from "react";
import { useOptionalWorkspace } from "@/apps/workspace/context/workspaceContextHandle";
import { useTranslation } from "@/lib/i18n";
import { Services } from "@/lib/workspace/services/services";
import type { UIService } from "@/lib/workspace/services/core/UIService";

/**
 * What a property field does when its write is refused.
 *
 * The fields put their old value back on a failure, which is right, but they used to do only that
 * and log: the value the author typed or picked slid back to the previous one with nothing saying
 * why, and read as the field ignoring them. A refusal with a reason of its own (a rename to an empty
 * name, say) carries it in the error's message, and the notice shows it.
 *
 * Optional workspace: the inspector framework also renders in tests and in windows without one.
 */
export function useFieldSaveFailure(): (fieldId: string, error: unknown) => void {
    const { t } = useTranslation();
    const workspace = useOptionalWorkspace();
    const context = workspace?.context ?? null;
    return useCallback((fieldId: string, error: unknown) => {
        console.error(`Failed to save field ${fieldId}:`, error);
        const ui = context?.services.get<UIService>(Services.UI);
        if (!ui) return;
        const detail = error instanceof Error ? error.message : typeof error === "string" ? error : undefined;
        ui.showNotification(t("properties.saveFailed"), "error", detail ? { detail } : undefined);
    }, [context, t]);
}
