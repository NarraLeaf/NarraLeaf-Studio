// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Services } from "@/lib/workspace/services/services";
import { ProjectAppTagsSection } from "./ProjectAppTagsSection";
import type { ProjectSectionProps } from "./types";

const mocks = vi.hoisted(() => ({ context: null as unknown }));
vi.mock("@/apps/workspace/context", () => ({ useWorkspace: () => ({ context: mocks.context, isInitialized: true }) }));
vi.mock("@/lib/app/bridge", () => ({ getInterface: () => ({ plugins: { list: () => Promise.resolve({ success: true, data: { plugins: [] } }) } }) }));
vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({ t: (key: string) => key, tn: (key: string, count: number) => `${key}:${count}`, has: () => false }),
}));
vi.mock("@/apps/workspace/components/ui/freezeGuard", async importOriginal => {
    const actual = await importOriginal<typeof import("@/apps/workspace/components/ui/freezeGuard")>();
    return { ...actual, useFreezeGuard: () => actual.makeFreezeGuard(false, "frozen") };
});

afterEach(cleanup);

describe("ProjectAppTagsSection", () => {
    it("abandons a variant rename on Escape", async () => {
        const renameTag = vi.fn();
        const tag = { id: "demo", name: "Demo", overrides: {} };
        const services = {
            [Services.AppTags]: {
                listTags: () => [tag], onTagsChanged: () => () => undefined,
                getProjectEndingSurfaceId: () => "", renameTag,
            },
            [Services.AssetSets]: { listSets: () => [] },
            [Services.UIGraph]: { getDocument: () => ({ blueprintDocument: {} }) },
            [Services.UIDocument]: { getDocument: () => ({ surfaces: [] }), onDocumentChanged: () => () => undefined },
            [Services.Story]: { listStories: () => [], getLibraryIndex: () => ({ stories: [] }) },
        } as Record<string, unknown>;
        mocks.context = { services: { get: (id: string) => services[id] } };
        render(<ProjectAppTagsSection {...({ config: { metadata: {} }, uiService: null } as unknown as ProjectSectionProps)} />);

        fireEvent.click(await screen.findByRole("button", { name: "Demo" }));
        const field = screen.getByLabelText("project.appTags.nameTitle") as HTMLInputElement;
        act(() => field.focus());
        fireEvent.change(field, { target: { value: "Edited" } });
        act(() => { fireEvent.keyDown(field, { key: "Escape" }); });

        expect(field.value).toBe("Demo");
        expect(document.activeElement).not.toBe(field);
        expect(renameTag).not.toHaveBeenCalled();
    });

    it("counts again once an edit elsewhere has settled", async () => {
        // The panel stays mounted behind the tab the cut point is written in. It counted when the
        // variants changed and never again, so it went on saying 0.
        const tag = { id: "demo", name: "Demo", overrides: {} };
        const story: { rows: { appTagId: string }[] } = { rows: [] };
        const listeners = new Set<() => void>();
        const loadStory = vi.fn(async () => story);
        const services = {
            [Services.AppTags]: { listTags: () => [tag], onTagsChanged: () => () => undefined, getProjectEndingSurfaceId: () => "" },
            [Services.AssetSets]: { listSets: () => [] },
            [Services.UIGraph]: { getDocument: () => ({ blueprintDocument: {} }), onGraphsChanged: () => () => undefined },
            [Services.UIDocument]: { getDocument: () => ({ surfaces: [] }), onDocumentChanged: () => () => undefined },
            [Services.Story]: {
                listStories: () => [{ id: "s1" }], getLibraryIndex: () => ({ stories: [] }), loadStory,
                onLibraryChanged: () => () => undefined,
                onDocumentChanged: (listener: () => void) => {
                    listeners.add(listener);
                    return () => listeners.delete(listener);
                },
            },
        } as Record<string, unknown>;
        mocks.context = { services: { get: (id: string) => services[id] } };
        const view = render(<ProjectAppTagsSection {...({ config: { metadata: {} }, uiService: null } as unknown as ProjectSectionProps)} />);

        fireEvent.click(await screen.findByRole("button", { name: "Demo" }));
        await screen.findByText("project.appTags.usedBy:0");
        const counted = loadStory.mock.calls.length;
        story.rows.push({ appTagId: "demo" });
        act(() => { for (let edit = 0; edit < 5; edit += 1) listeners.forEach(listener => listener()); });

        await screen.findByText("project.appTags.usedBy:1");
        // Five edits in a row are one count.
        expect(loadStory.mock.calls.length).toBe(counted + 1);

        view.unmount();
        expect(listeners.size).toBe(0);
    });

    it("counts current references before confirming variant deletion", async () => {
        const tag = { id: "demo", name: "Demo", overrides: {} };
        const graph: { appTagId?: string } = {};
        const services = {
            [Services.AppTags]: { listTags: () => [tag], onTagsChanged: () => () => undefined, getProjectEndingSurfaceId: () => "" },
            [Services.AssetSets]: { listSets: () => [] },
            [Services.UIGraph]: { getDocument: () => ({ blueprintDocument: {}, graph }) },
            [Services.UIDocument]: { getDocument: () => ({ surfaces: [] }), onDocumentChanged: () => () => undefined },
            [Services.Story]: { listStories: () => [], getLibraryIndex: () => ({ stories: [] }) },
        } as Record<string, unknown>;
        mocks.context = { services: { get: (id: string) => services[id] } };
        const confirm = vi.fn().mockResolvedValue(false);
        render(<ProjectAppTagsSection {...({ config: { metadata: {} }, uiService: { showDestructiveConfirm: confirm } } as unknown as ProjectSectionProps)} />);

        fireEvent.click(await screen.findByRole("button", { name: "Demo" }));
        await screen.findByText("project.appTags.usedBy:0");
        graph.appTagId = "demo";
        fireEvent.click(screen.getByRole("button", { name: "project.appTags.delete" }));

        await waitFor(() => expect(confirm).toHaveBeenCalledWith(
            "project.appTags.deleteConfirm", "project.appTags.deleteDetail:1", "project.appTags.delete",
        ));
    });
});
