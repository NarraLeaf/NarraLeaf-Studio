import { createContext, useContext, type ReactNode } from "react";

import { heldAmong, useHeldAssets, type HeldAsset } from "@/lib/workspace/services/teamDocs/teamHeldAssets";

const EditedAssetContext = createContext<string | null>(null);

/**
 * Names the one asset everything inside edits, so the guard its controls go through can switch them
 * off while a teammate has it locked.
 */
export function EditedAsset({ assetId, children }: { assetId: string | null; children: ReactNode }) {
    return <EditedAssetContext.Provider value={assetId}>{children}</EditedAssetContext.Provider>;
}

/** The teammate's lock on the asset edited here, or null. For `useFreezeGuard`. */
export function useEditedAssetHeld(): HeldAsset | null {
    const assetId = useContext(EditedAssetContext);
    const locks = useHeldAssets();
    return assetId === null ? null : heldAmong(locks, [assetId]);
}
