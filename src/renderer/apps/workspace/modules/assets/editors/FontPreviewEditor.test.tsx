// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FontPreviewEditor } from "./FontPreviewEditor";

const BYTES = new Uint8Array([1, 2, 3, 4]).buffer;

vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("./useFollowedAsset", () => ({ useFollowedAsset: (asset: unknown) => asset }));
vi.mock("./useAssetBlobUrl", () => ({ useAssetBlobUrl: () => ({ url: "blob:file:///font", loading: false, failure: null }) }));
vi.mock("./useAssetReadNotice", () => ({ useAssetReadNotice: () => null }));
vi.mock("@/apps/workspace/components/layout/EditorProjectUndoKeybindings", () => ({ EditorProjectUndoKeybindings: () => null }));

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it("builds the face from the font's bytes, which a file:// window can load and a blob URL is not", async () => {
    const sources: unknown[] = [];
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, arrayBuffer: async () => BYTES }));
    vi.stubGlobal("FontFace", class {
        constructor(_family: string, source: unknown) {
            sources.push(source);
        }
        async load() {
            return this;
        }
    });
    const added = vi.fn();
    Object.defineProperty(document, "fonts", { configurable: true, value: { add: added, delete: vi.fn() } });

    render(<FontPreviewEditor tabId="preview" payload={{ asset: { id: "font", name: "Serif.ttf" } } as never} active />);

    await waitFor(() => expect(added).toHaveBeenCalledTimes(1));
    expect(sources).toEqual([BYTES]);
});
