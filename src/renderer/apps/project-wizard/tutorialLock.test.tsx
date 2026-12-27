// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TUTORIAL_TEMPLATE_ID } from "@shared/constants/tutorial";
import { defaultProjectData } from "./constants";
import type { ProjectData, ProjectTemplate } from "./types";

const bridge = vi.hoisted(() => ({
    getWindowProps: vi.fn(),
    getDefaultProjectDirectory: vi.fn(),
    listLocalAppIds: vi.fn(),
    getAvailability: vi.fn(),
}));

vi.mock("@/lib/i18n", () => ({
    useTranslation: () => ({
        t: (key: string) => key,
        locale: "en",
    }),
    translate: (key: string) => key,
}));

vi.mock("@/lib/settings/useGlobalSetting", () => ({
    useGlobalSetting: () => "",
}));

vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({
        getWindowProps: bridge.getWindowProps,
        listLocalAppIds: bridge.listLocalAppIds,
        workspace: { getDefaultProjectDirectory: bridge.getDefaultProjectDirectory },
        vcs: { getAvailability: bridge.getAvailability },
    }),
}));

import { OriginStep } from "./steps/OriginStep";
import { ProjectStep } from "./steps/ProjectStep";
import { StageStep } from "./steps/StageStep";
import { useProjectWizard } from "./hooks/useProjectWizard";

const templates: ProjectTemplate[] = [
    {
        id: "empty",
        name: "Empty",
        description: "Start from a blank project",
        stageSizes: [],
        parts: [],
    },
    {
        id: TUTORIAL_TEMPLATE_ID,
        name: "Skeleton",
        description: "Starter content",
        contentTemplateId: TUTORIAL_TEMPLATE_ID,
        stageSizes: [{ width: 1920, height: 1080 }],
        parts: [
            { id: "story", name: "Sample story", description: "", requires: ["characters", "files"] },
            { id: "characters", name: "Sample characters", description: "", requires: [] },
            { id: "files", name: "Sample files", description: "", requires: [] },
        ],
    },
    {
        id: "other",
        name: "Other",
        description: "Another template",
        contentTemplateId: "other",
        stageSizes: [{ width: 1280, height: 720 }],
        parts: [],
    },
];

function makeProjectData(overrides: Partial<ProjectData> = {}): ProjectData {
    return {
        ...defaultProjectData,
        sourceLocale: "en",
        template: TUTORIAL_TEMPLATE_ID,
        contentTemplateId: TUTORIAL_TEMPLATE_ID,
        resolution: "1920x1080",
        ...overrides,
    };
}

function projectStepProps(overrides: { updateProjectData?: (updates: Partial<ProjectData>) => void } = {}) {
    return {
        projectData: makeProjectData(),
        updateProjectData: overrides.updateProjectData ?? vi.fn(),
        updateProjectName: vi.fn(),
        updateAppId: vi.fn(),
        validationErrors: {},
        appIdTakenBy: null,
        directoryValidation: null,
        isValidatingDirectory: false,
        onLocationChange: vi.fn(),
        onLocationBlur: vi.fn().mockResolvedValue(true),
        onLocationFocus: vi.fn(),
        onSelectDirectory: vi.fn().mockResolvedValue(undefined),
        isSelectingDirectory: false,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    bridge.getWindowProps.mockResolvedValue({ success: true, data: {} });
    bridge.getDefaultProjectDirectory.mockResolvedValue({ success: true, data: { dir: "/projects" } });
    bridge.listLocalAppIds.mockResolvedValue({ success: true, data: { projects: [] } });
    bridge.getAvailability.mockResolvedValue({
        success: true,
        data: { available: true },
    });
});

afterEach(cleanup);

describe("OriginStep tutorial lock", () => {
    it("keeps skeleton selected and blocks template, origin and parts interactions", () => {
        const updateProjectData = vi.fn();
        const onFlowChange = vi.fn();
        const { container, rerender } = render(
            <OriginStep
                projectData={makeProjectData()}
                updateProjectData={updateProjectData}
                flow="create"
                onFlowChange={onFlowChange}
                templates={templates}
                tutorialActive
            />,
        );

        expect(container.querySelector('[data-tour="wizard-template"]')).not.toBeNull();
        expect(container.querySelector('[data-tour="wizard-template-list"]')).not.toBeNull();
        const skeleton = container.querySelector<HTMLButtonElement>('[data-template-id="skeleton"]')!;
        const other = container.querySelector<HTMLButtonElement>('[data-template-id="other"]')!;
        expect(skeleton.disabled).toBe(true);
        expect(skeleton.getAttribute("aria-pressed")).toBe("true");
        expect(other.disabled).toBe(true);

        fireEvent.click(other);
        fireEvent.click(skeleton);
        expect(updateProjectData).not.toHaveBeenCalled();

        const importOrigin = screen.getByText("wizard.origin.import.label").closest("button")!;
        expect(importOrigin.disabled).toBe(true);
        fireEvent.click(importOrigin);
        expect(onFlowChange).not.toHaveBeenCalled();

        const partsTrigger = screen.getByRole("button", { name: "wizard.template.parts.label" }) as HTMLButtonElement;
        expect(partsTrigger.disabled).toBe(true);
        fireEvent.click(partsTrigger);
        expect(screen.queryByRole("menu")).toBeNull();
        expect(updateProjectData).not.toHaveBeenCalled();

        // Returning to this page keeps the same props and therefore the same lock.
        rerender(
            <OriginStep
                projectData={makeProjectData()}
                updateProjectData={updateProjectData}
                flow="create"
                onFlowChange={onFlowChange}
                templates={templates}
                tutorialActive
            />,
        );
        expect(container.querySelector<HTMLButtonElement>('[data-template-id="skeleton"]')!.disabled).toBe(true);
    });

    it("leaves ordinary wizard template and parts interactions available", () => {
        const updateProjectData = vi.fn();
        render(
            <OriginStep
                projectData={makeProjectData()}
                updateProjectData={updateProjectData}
                flow="create"
                onFlowChange={vi.fn()}
                templates={templates}
            />,
        );

        fireEvent.click(screen.getByText("Other").closest("button")!);
        expect(updateProjectData).toHaveBeenCalledWith(expect.objectContaining({
            template: "other",
            leaveOutParts: [],
        }));

        updateProjectData.mockClear();
        fireEvent.click(screen.getByRole("button", { name: "wizard.template.parts.label" }));
        fireEvent.click(screen.getByRole("checkbox", { name: "Sample story" }));
        expect(updateProjectData).toHaveBeenCalledWith({ leaveOutParts: ["story"] });
    });
});

describe("ProjectStep tutorial VCS lock", () => {
    it("never falls back to no version control when the tutorial is active", async () => {
        bridge.getAvailability.mockResolvedValue({
            success: true,
            data: { available: false, reason: "unsupported-platform" },
        });
        const updateProjectData = vi.fn();
        const { container } = render(
            <ProjectStep {...projectStepProps({ updateProjectData })} tutorialActive />,
        );

        expect(container.querySelector('[data-tour="wizard-project"]')).not.toBeNull();
        expect(container.querySelector('[data-tour="wizard-project-form"]')).not.toBeNull();
        const versionControl = screen.getByRole("button", { name: "wizard.fields.versionControl" }) as HTMLButtonElement;
        expect(versionControl.disabled).toBe(true);

        await waitFor(() => expect(bridge.getAvailability).toHaveBeenCalled());
        await act(async () => {
            await Promise.resolve();
        });
        expect(updateProjectData).not.toHaveBeenCalledWith({ versionControl: "none" });
    });

    it("forces lore in the tutorial when the incoming choice was none", async () => {
        bridge.getAvailability.mockResolvedValue({
            success: true,
            data: { available: false, reason: "unsupported-platform" },
        });
        const updateProjectData = vi.fn();
        render(
            <ProjectStep
                {...projectStepProps({ updateProjectData })}
                projectData={makeProjectData({ versionControl: "none" })}
                tutorialActive
            />,
        );

        await waitFor(() => expect(updateProjectData).toHaveBeenCalledWith({ versionControl: "lore" }));
        expect(updateProjectData).not.toHaveBeenCalledWith({ versionControl: "none" });
    });

    it("keeps the ordinary unavailable-VCS fallback for non-tutorial wizards", async () => {
        bridge.getAvailability.mockResolvedValue({
            success: true,
            data: { available: false, reason: "unsupported-platform" },
        });
        const updateProjectData = vi.fn();
        render(
            <ProjectStep {...projectStepProps({ updateProjectData })} />,
        );

        await waitFor(() => expect(updateProjectData).toHaveBeenCalledWith({ versionControl: "none" }));
    });
});

describe("wizard tutorial data-tour targets", () => {
    it("keeps the stage form and adds the chapter target", () => {
        const { container } = render(
            <StageStep
                projectData={makeProjectData()}
                updateProjectData={vi.fn()}
                templateStageSizes={[{ width: 1920, height: 1080 }]}
            />,
        );

        expect(container.querySelector('[data-tour="wizard-stage-form"]')).not.toBeNull();
        expect(container.querySelector('[data-tour="wizard-stage"]')).not.toBeNull();
    });
});

describe("useProjectWizard tutorial lock", () => {
    it("locks template, parts, VCS and flow while keeping author fields editable", async () => {
        const { result, unmount } = renderHook(() => useProjectWizard(true));

        await waitFor(() => expect(result.current.projectData.template).toBe(TUTORIAL_TEMPLATE_ID));
        expect(result.current.projectData.leaveOutParts).toEqual([]);
        expect(result.current.projectData.versionControl).toBe("lore");
        expect(result.current.steps).toEqual(["origin", "project", "stage", "review"]);

        act(() => {
            result.current.updateProjectData({
                template: "empty",
                leaveOutParts: ["story"],
                versionControl: "none",
            });
        });
        expect(result.current.projectData.template).toBe(TUTORIAL_TEMPLATE_ID);
        expect(result.current.projectData.leaveOutParts).toEqual([]);
        expect(result.current.projectData.versionControl).toBe("lore");

        act(() => result.current.setFlow("import"));
        expect(result.current.flow).toBe("create");
        expect(result.current.steps).toEqual(["origin", "project", "stage", "review"]);

        act(() => result.current.updateProjectData({ name: "Tour project" }));
        expect(result.current.projectData.name).toBe("Tour project");
        expect(result.current.projectData.template).toBe(TUTORIAL_TEMPLATE_ID);

        // Walking away from origin and back must not reopen the template or parts.
        await act(async () => {
            await result.current.nextStep();
        });
        expect(result.current.currentStep).toBe("project");
        act(() => result.current.goBackTo("origin"));
        expect(result.current.currentStep).toBe("origin");
        act(() => result.current.updateProjectData({
            template: "empty",
            leaveOutParts: ["story"],
            versionControl: "none",
        }));
        expect(result.current.projectData.template).toBe(TUTORIAL_TEMPLATE_ID);
        expect(result.current.projectData.leaveOutParts).toEqual([]);
        expect(result.current.projectData.versionControl).toBe("lore");

        unmount();
    });

    it("keeps the create flow and origin page when window props land as a tutorial starts", async () => {
        bridge.getWindowProps.mockResolvedValue({
            success: true,
            data: { tutorialRunId: "run-1", packagePath: "/packages/example.nlspkg" },
        });
        const { result, unmount } = renderHook(() => useProjectWizard(true));

        await waitFor(() => expect(result.current.tutorialRunId).toBe("run-1"));
        await waitFor(() => expect(result.current.flow).toBe("create"));
        expect(result.current.currentStep).toBe("origin");
        expect(result.current.projectData.template).toBe(TUTORIAL_TEMPLATE_ID);
        expect(result.current.projectData.leaveOutParts).toEqual([]);
        expect(result.current.projectData.versionControl).toBe("lore");

        unmount();
    });

    it("does not change ordinary wizard choices", async () => {
        const { result, unmount } = renderHook(() => useProjectWizard());

        await waitFor(() => expect(bridge.getWindowProps).toHaveBeenCalled());
        act(() => {
            result.current.updateProjectData({
                template: "empty",
                leaveOutParts: ["story"],
                versionControl: "none",
            });
        });
        expect(result.current.projectData.template).toBe("empty");
        expect(result.current.projectData.leaveOutParts).toEqual(["story"]);
        expect(result.current.projectData.versionControl).toBe("none");

        act(() => result.current.setFlow("import"));
        expect(result.current.flow).toBe("import");

        unmount();
    });
});
