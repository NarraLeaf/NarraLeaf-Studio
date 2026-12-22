import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import type { AssetsService } from "@/lib/workspace/services/core/AssetsService";
import { AssetType } from "@/lib/workspace/services/assets/assetTypes";
import { resolveEditorAssetSetMember } from "@/lib/workspace/assets/resolveWorkspaceAssetUrl";
import { Services } from "@/lib/workspace/services/services";

export type ImageSize = { width: number; height: number };

/** By asset and content, so a replaced file is measured again. Null while it is being read. */
const sizes = new Map<string, ImageSize | null>();

/**
 * How large a picture in the library is, or null when that has not been read yet.
 *
 * An asset's record does not carry its dimensions, and reading them takes the file. Asking starts the
 * read, so a bar that asks when an image is selected has the answer by the time something in it is
 * chosen - in the same turn, which keeps that choice one undo step.
 */
export function imageAssetSize(documentService: UIDocumentService, assetId: string): ImageSize | null {
    try {
        const context = documentService.getContext();
        const assetsService = context.services.get<AssetsService>(Services.Assets);
        const asset = assetsService.getAssets()[AssetType.Image]?.[resolveEditorAssetSetMember(context, assetId) ?? assetId];
        if (!asset) {
            return null;
        }
        const key = `${asset.id} ${asset.hash}`;
        if (!sizes.has(key)) {
            sizes.set(key, null);
            void assetsService.fetch(asset).then(
                result => {
                    const metadata = result.success ? result.data?.metadata : undefined;
                    if (metadata) {
                        sizes.set(key, { width: metadata.width, height: metadata.height });
                    } else {
                        sizes.delete(key);
                    }
                },
                () => sizes.delete(key),
            );
        }
        return sizes.get(key) ?? null;
    } catch {
        // A document service with no workspace around it has no library to measure.
        return null;
    }
}
