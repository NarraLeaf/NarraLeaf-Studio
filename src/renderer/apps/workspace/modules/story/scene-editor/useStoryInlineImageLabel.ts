import { useCallback } from "react";
import type { StoryInlineImage } from "@shared/types/story";
import { useOptionalWorkspace } from "@/apps/workspace/context";
import { useAssetLibraryRevision } from "@/lib/workspace/hooks/useAssetLibraryRevision";
import type { AssetsService } from "@/lib/workspace/services/core/AssetsService";
import { AssetType } from "@/lib/workspace/services/assets/assetTypes";
import { Services } from "@/lib/workspace/services/services";
import { resolveEditorAssetSetMember } from "@/lib/workspace/assets/resolveWorkspaceAssetUrl";

/**
 * Names an inline image by its asset record when one exists, falling back to alt text and then the
 * id. Asset records are mutated in place, so the library revision is read to refresh a rename while
 * an editor row stays open.
 */
export function useStoryInlineImageLabel(): (image: StoryInlineImage) => string {
    const workspace = useOptionalWorkspace();
    const context = workspace?.context ?? null;
    const isInitialized = workspace?.isInitialized ?? false;
    const libraryRevision = useAssetLibraryRevision();

    return useCallback((image: StoryInlineImage) => {
        if (context && isInitialized) {
            try {
                const assets = context.services.get<AssetsService>(Services.Assets);
                const fileId = resolveEditorAssetSetMember(context, image.assetId) ?? image.assetId;
                const name = assets.getAssets()?.[AssetType.Image]?.[fileId]?.name;
                if (name) {
                    return name;
                }
            } catch {
                // The workspace is still starting up or this row is rendered outside one; use the fallback.
            }
        }
        return image.alt || image.assetId;
    }, [context, isInitialized, libraryRevision]);
}
