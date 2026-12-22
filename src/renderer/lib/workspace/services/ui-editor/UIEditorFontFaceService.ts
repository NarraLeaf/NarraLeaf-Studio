import { AssetType } from "../assets/assetTypes";
import type { Asset } from "../assets/types";
import { AssetsService } from "../core/AssetsService";
import { Service } from "../Service";
import { IUIEditorFontFaceService, Services, WorkspaceContext } from "../services";
import { UNRENDERABLE_FONT_FORMATS } from "@shared/typography/fontFormats";

export type EditorFontAcquireResult =
    | { ok: true; cssFamily: string }
    | { ok: false; error: string };

type FontEntry = {
    refCount: number;
    readonly cssFamily: string;
    revision: number;
    loaded?: FontFace;
    loading?: Promise<EditorFontAcquireResult>;
};

/**
 * Kept here as a set for the two lookups below, but **not decided here** any more.
 *
 * This service was the only place that knew these formats cannot be drawn, so a file it refused to
 * load could still be imported and then sit on the project's font stack rendering nothing. The table
 * moved to `@shared/typography/fontFormats`, where the import gate reads it too.
 */
const UNSUPPORTED_FORMATS = new Set(Object.keys(UNRENDERABLE_FONT_FORMATS));

/** The family a font asset is registered under; also how a page screenshot finds the font's bytes. */
export function cssFamilyForAssetId(assetId: string): string {
    return `nlEditorFont_${assetId.replace(/[^a-zA-Z0-9]/g, "_")}`;
}

/** The formats an editor window can draw; `UNSUPPORTED_FORMATS` are the ones an import refuses. */
const DRAWN_FORMATS = new Set(["woff2", "woff", "ttf", "otf"]);

/**
 * Ref-counted FontFace registration for UI editor previews (canvas + inspector), torn down when
 * unused.
 *
 * A face is built from the font's bytes, never from a `blob:` URL of them. Studio's windows are
 * `file://` documents, whose origin is opaque, and the browser's font loader asks for a font in CORS
 * mode: the URL is refused with a bare `NetworkError`, and every imported font was drawn in the next
 * family of its list.
 */
export class UIEditorFontFaceService extends Service<UIEditorFontFaceService> implements IUIEditorFontFaceService {
    private assetsService: AssetsService | null = null;
    private readonly entries = new Map<string, FontEntry>();
    private unsubscribers: Array<() => void> = [];

    protected async init(ctx: WorkspaceContext, depend: (services: Service[]) => Promise<void>): Promise<void> {
        const assetsService = ctx.services.get<AssetsService>(Services.Assets);
        await depend([assetsService]);
        this.assetsService = assetsService;

        this.unsubscribers.push(
            assetsService.getEvents().on("deleted", (asset: Asset<AssetType>) => {
                if (asset.type === AssetType.Font) {
                    this.invalidate(asset.id);
                }
            }),
            assetsService.getEvents().on("updated", (asset: Asset<AssetType>) => {
                if (asset.type === AssetType.Font) {
                    this.invalidate(asset.id);
                }
            }),
        );
    }

    public dispose(_ctx: WorkspaceContext): void | Promise<void> {
        for (const u of this.unsubscribers) {
            u();
        }
        this.unsubscribers = [];
        for (const entry of this.entries.values()) {
            this.teardownLoaded(entry);
        }
        this.entries.clear();
        this.assetsService = null;
    }

    public async acquire(assetId: string): Promise<EditorFontAcquireResult> {
        const assetsService = this.assetsService;
        if (!assetsService) {
            return { ok: false, error: "Assets service not ready" };
        }

        let entry = this.entries.get(assetId);
        if (!entry) {
            entry = { refCount: 0, cssFamily: cssFamilyForAssetId(assetId), revision: 0 };
            this.entries.set(assetId, entry);
        }
        entry.refCount += 1;

        while (true) {
            if (entry.loaded) {
                return { ok: true, cssFamily: entry.cssFamily };
            }
            const revision = entry.revision;
            const result = await this.ensureLoading(assetId, entry);
            if (this.entries.get(assetId) !== entry) {
                return { ok: false, error: "Font load aborted" };
            }
            if (entry.revision !== revision) {
                continue;
            }
            if (!result.ok) {
                entry.refCount -= 1;
                if (entry.refCount <= 0) {
                    this.entries.delete(assetId);
                }
            }
            return result;
        }
    }

    public release(assetId: string): void {
        const entry = this.entries.get(assetId);
        if (!entry) {
            return;
        }
        entry.refCount -= 1;
        if (entry.refCount <= 0) {
            this.teardownLoaded(entry);
            this.entries.delete(assetId);
        }
    }

    public invalidate(assetId: string): void {
        const entry = this.entries.get(assetId);
        if (!entry) {
            return;
        }
        entry.revision += 1;
        this.teardownLoaded(entry);
        entry.loading = undefined;
        if (entry.refCount > 0) {
            void this.ensureLoading(assetId, entry);
        }
    }

    private ensureLoading(assetId: string, entry: FontEntry): Promise<EditorFontAcquireResult> {
        if (!entry.loading) {
            const loading = this.loadIntoEntry(assetId, entry, entry.revision)
                .catch((error: unknown): EditorFontAcquireResult => ({
                    ok: false,
                    error: error instanceof Error ? error.message : String(error),
                }))
                .finally(() => {
                    if (entry.loading === loading) {
                        entry.loading = undefined;
                    }
                });
            entry.loading = loading;
        }
        return entry.loading;
    }

    private teardownLoaded(entry: FontEntry): void {
        if (!entry.loaded) {
            return;
        }
        try {
            void document.fonts.delete(entry.loaded);
        } catch {
            // ignore
        }
        entry.loaded = undefined;
    }

    private async loadIntoEntry(assetId: string, entry: FontEntry, revision: number): Promise<EditorFontAcquireResult> {
        const assetsService = this.assetsService;
        if (!assetsService) {
            return { ok: false, error: "Assets service not ready" };
        }

        const asset = assetsService.getAssets()[AssetType.Font]?.[assetId];
        if (!asset) {
            return { ok: false, error: "Font asset not found" };
        }

        const extFmt = (asset.ext ?? "").toLowerCase().replace(/^\./, "");
        if (extFmt && UNSUPPORTED_FORMATS.has(extFmt)) {
            return {
                ok: false,
                error: `Font format ".${extFmt}" is not supported in the editor`,
            };
        }

        const fetched = await assetsService.fetch(asset);
        if (!fetched.success || !fetched.data?.data) {
            return { ok: false, error: fetched.error ?? "Failed to load font" };
        }

        const buffer = fetched.data.data;
        const metaFmt = fetched.data.metadata.format.toLowerCase().replace(/^\./, "");
        const resolvedFormat = metaFmt || extFmt;
        if (UNSUPPORTED_FORMATS.has(resolvedFormat)) {
            return {
                ok: false,
                error: `Font format ".${resolvedFormat}" is not supported in the editor`,
            };
        }
        if (!DRAWN_FORMATS.has(resolvedFormat)) {
            return { ok: false, error: "Font format is not supported in the editor" };
        }

        if (this.entries.get(assetId) !== entry || entry.revision !== revision) {
            return { ok: false, error: "Font load aborted" };
        }

        let fontFace: FontFace;
        try {
            fontFace = new FontFace(entry.cssFamily, new Uint8Array(buffer).buffer);
            await fontFace.load();
            document.fonts.add(fontFace);
        } catch (err) {
            return {
                ok: false,
                error: err instanceof Error ? err.message : String(err),
            };
        }

        if (this.entries.get(assetId) !== entry || entry.revision !== revision) {
            try {
                void document.fonts.delete(fontFace);
            } catch {
                // ignore
            }
            return { ok: false, error: "Font load aborted" };
        }

        entry.loaded = fontFace;
        return { ok: true, cssFamily: entry.cssFamily };
    }
}
