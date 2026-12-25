// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UISurface } from "@shared/types/ui-editor/document";
import { installVirtualLayoutStub } from "@/lib/utils/virtualLayoutTestStub";
import { SurfaceList } from "./SurfaceList";

vi.mock("@/lib/i18n", () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("./LivePreviewFrame", () => ({
    LivePreviewFrame: ({ previewId }: { previewId: string }) => <div data-preview={previewId} />,
}));

function surface(index: number): UISurface {
    return {
        id: `surface-${index}`,
        name: `Page ${index}`,
        host: "app",
        kind: "appSurface",
        designSize: { width: 1280, height: 720 },
        rootElementId: "root",
    };
}

let restoreLayout: () => void = () => undefined;

beforeEach(() => {
    restoreLayout = installVirtualLayoutStub({ viewport: 300, row: 80, width: 400 });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
});

afterEach(() => {
    cleanup();
    restoreLayout();
    vi.restoreAllMocks();
});

describe("SurfaceList windowing", () => {
    it("only mounts cards near the visible viewport", async () => {
        const surfaces = Array.from({ length: 80 }, (_, index) => surface(index));
        render(
            <SurfaceList
                surfaces={surfaces}
                entrySurfaceId="surface-0"
                onSurfaceClick={() => undefined}
                onOpenMenu={() => undefined}
            />,
        );

        await waitFor(() => expect(document.querySelectorAll("[data-surface-card]").length).toBeGreaterThan(0));

        expect(document.querySelectorAll("[data-surface-card]").length).toBeLessThan(surfaces.length / 2);
        expect(document.querySelector('[data-surface-card="surface-0"]')).not.toBeNull();
        expect(document.querySelector('[data-surface-card="surface-79"]')).toBeNull();
    });

    it("mounts later cards after the scroller moves", async () => {
        const surfaces = Array.from({ length: 80 }, (_, index) => surface(index));
        render(
            <SurfaceList
                surfaces={surfaces}
                entrySurfaceId="surface-0"
                onSurfaceClick={() => undefined}
                onOpenMenu={() => undefined}
            />,
        );

        await waitFor(() => expect(document.querySelectorAll("[data-surface-card]").length).toBeGreaterThan(0));
        const scroller = document.querySelector("[data-surface-list]") as HTMLElement;
        scroller.scrollTop = 6000;
        scroller.dispatchEvent(new Event("scroll"));

        await waitFor(() => expect(document.querySelector('[data-surface-card="surface-79"]')).not.toBeNull());
        expect(document.querySelector('[data-surface-card="surface-0"]')).toBeNull();
    });
});
