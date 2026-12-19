import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    TUTORIAL_SESSION_KEY,
    TUTORIAL_STATE_KEY,
    TUTORIAL_VERSION,
} from "@shared/constants/tutorial";
import {
    clearTutorialSession,
    markTutorialOffered,
    setTutorialSession,
    startTutorialFromLauncher,
    startTutorialFromWorkspace,
} from "./session";

const fixture = vi.hoisted(() => ({
    getGlobalState: vi.fn(),
    setGlobalState: vi.fn(),
    deleteGlobalState: vi.fn(),
    launchProjectWizard: vi.fn(),
    launchWorkspace: vi.fn(),
}));

vi.mock("@/lib/app/bridge", () => ({ getInterface: () => ({
    app: {
        state: {
            getGlobalState: fixture.getGlobalState,
            setGlobalState: fixture.setGlobalState,
            deleteGlobalState: fixture.deleteGlobalState,
        },
        launchProjectWizard: fixture.launchProjectWizard,
    },
    workspace: { launch: fixture.launchWorkspace },
}) }));

let storedSession: unknown;
let storedMarker: unknown;

beforeEach(() => {
    vi.resetAllMocks();
    storedSession = undefined;
    storedMarker = undefined;
    fixture.getGlobalState.mockImplementation(async (key: string) => ({
        success: true,
        data: { value: key === TUTORIAL_SESSION_KEY ? storedSession : storedMarker },
    }));
    fixture.setGlobalState.mockImplementation(async (key: string, value: unknown) => {
        if (key === TUTORIAL_SESSION_KEY) storedSession = value;
        if (key === TUTORIAL_STATE_KEY) storedMarker = value;
        return { success: true };
    });
    fixture.deleteGlobalState.mockImplementation(async () => {
        storedSession = undefined;
        return { success: true };
    });
    fixture.launchWorkspace.mockResolvedValue({ success: true });
});

describe("tutorial session persistence", () => {
    it("surfaces a refused session write", async () => {
        fixture.setGlobalState.mockResolvedValueOnce({ success: false, error: "denied" });
        await expect(setTutorialSession({ id: "run-1", phase: "workspace" })).rejects.toThrow("denied");
    });

    it("surfaces a refused offer-marker write", async () => {
        fixture.setGlobalState.mockResolvedValueOnce({ success: false, error: "denied" });
        await expect(markTutorialOffered()).rejects.toThrow("denied");
    });

    it("only clears the session belonging to the given run", async () => {
        storedSession = { id: "other-run", phase: "workspace" };
        await clearTutorialSession("run-1");
        expect(fixture.deleteGlobalState).not.toHaveBeenCalled();

        storedSession = { id: "run-1", phase: "workspace" };
        await clearTutorialSession("run-1");
        expect(fixture.deleteGlobalState).toHaveBeenCalledWith([TUTORIAL_SESSION_KEY]);
        expect(storedSession).toBeUndefined();
    });
});

describe("replaying the tutorial", () => {
    it("starts from the launcher spotlight and records the offer", async () => {
        await startTutorialFromLauncher();
        expect(storedSession).toEqual(expect.objectContaining({ phase: "launcher" }));
        expect((storedSession as { id: string }).id).toBeTruthy();
        expect(storedMarker).toBe(TUTORIAL_VERSION);
    });

    it("rolls back the session when recording the offer fails", async () => {
        fixture.setGlobalState.mockImplementationOnce(async (key: string, value: unknown) => {
            storedSession = value;
            return { success: true };
        }).mockResolvedValueOnce({ success: false, error: "marker failed" });
        await expect(startTutorialFromLauncher()).rejects.toThrow("marker failed");
        expect(storedSession).toBeUndefined();
        expect(fixture.deleteGlobalState).toHaveBeenCalledWith([TUTORIAL_SESSION_KEY]);
    });

    it("keeps the current workspace open while replaying from Help", async () => {
        fixture.launchProjectWizard.mockImplementation(async (props: { tutorialRunId?: string }) => {
            expect(props.tutorialRunId).toBe((storedSession as { id: string }).id);
            return { success: true, data: { created: true, projectPath: "/tmp/tutorial-project" } };
        });

        await startTutorialFromWorkspace();

        expect(fixture.launchProjectWizard).toHaveBeenCalledWith(expect.objectContaining({ tutorialRunId: expect.any(String) }));
        expect(fixture.launchWorkspace).toHaveBeenCalledWith({ projectPath: "/tmp/tutorial-project" }, false);
        expect(storedSession).toEqual(expect.objectContaining({
            id: fixture.launchProjectWizard.mock.calls[0][0].tutorialRunId,
            phase: "workspace",
            projectPath: "/tmp/tutorial-project",
        }));
    });

    it("clears the run when the wizard is cancelled", async () => {
        fixture.launchProjectWizard.mockResolvedValue({ success: true, data: null });
        await startTutorialFromWorkspace();
        expect(fixture.launchWorkspace).not.toHaveBeenCalled();
        expect(storedSession).toBeUndefined();
    });
});
