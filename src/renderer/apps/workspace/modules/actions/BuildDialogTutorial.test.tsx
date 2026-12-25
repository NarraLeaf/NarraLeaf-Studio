// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RELEASE_APP_TAG } from "@shared/types/appTag";
import type { BuildPreflightFinding, GameBuildRequest } from "@shared/types/gameBuild";
import { BuildDialogContent, type BuildDialogInfo } from "./BuildDialog";
import { initialDialogState, type BuildDialogPage, type BuildDialogState } from "./buildDialogState";

afterEach(cleanup);

const info: BuildDialogInfo = {
    dlcs: [],
    hostPlatform: "macos",
    hostArch: "arm64",
    productName: "My Game",
    appId: "com.example.game",
    appTags: [RELEASE_APP_TAG],
    baseIdentity: { displayName: "My Game", identifier: "com.example.game", version: "1.0.0" },
    configurablePlugins: [],
    locales: [],
    defaultOutputDir: "/tmp/dist",
    electronMirror: "",
    player: { publisherId: "", author: "" },
};

const state: BuildDialogState = initialDialogState(null, "macos", "arm64");
const blockingFinding: BuildPreflightFinding = {
    code: "no-targets",
    severity: "error",
    section: "targets",
};
const noop = () => undefined;

function renderDialog(options: {
    tutorial?: boolean;
    initialPage?: BuildDialogPage;
    findings?: BuildPreflightFinding[];
} = {}) {
    const onCommit = vi.fn<(request: GameBuildRequest) => void>();
    const onCancel = vi.fn();
    const onTutorialCommit = vi.fn();
    render(
        <BuildDialogContent
            info={info}
            initialState={state}
            initialPage={options.initialPage ?? "output"}
            copyright=""
            signing={{}}
            initialContent={{ encryptAssets: false, networkPolicy: "off" }}
            initialPlugins={[]}
            appTagService={null}
            loadStoryUsage={null}
            loadPlatformGaps={null}
            onChange={noop}
            onPersistContent={async () => undefined}
            onRescanPlugins={async () => []}
            onEditIdentity={noop}
            onEditSigning={noop}
            onCommit={onCommit}
            onCancel={onCancel}
            runPreflight={async () => options.findings ?? []}
            tutorial={options.tutorial}
            onTutorialCommit={onTutorialCommit}
        />,
    );
    return { onCommit, onCancel, onTutorialCommit };
}

function dialogRoot(): HTMLElement {
    return document.querySelector<HTMLElement>('[data-tour="build-dialog"]')!;
}

function startButton(): HTMLButtonElement {
    return document.querySelector<HTMLButtonElement>('[data-tour="build-start"]')!;
}

describe("the build dialog's tutorial mode", () => {
    it("marks the dialog and its Start Build button, and starts a normal build unchanged", () => {
        const { onCommit, onCancel, onTutorialCommit } = renderDialog();

        expect(dialogRoot().getAttribute("data-build-page")).toBe("output");
        expect(document.querySelector('[data-tour="build-tutorial-notice"]')).toBeNull();
        expect(document.querySelector('[data-tour="build-start"]')).not.toBeNull();

        fireEvent.click(startButton());

        expect(onCommit).toHaveBeenCalledTimes(1);
        expect(onCancel).not.toHaveBeenCalled();
        expect(onTutorialCommit).not.toHaveBeenCalled();
    });

    it("shows the notice and ends the tour on Start Build without committing a build", async () => {
        const { onCommit, onCancel, onTutorialCommit } = renderDialog({ tutorial: true });

        expect(dialogRoot().getAttribute("data-build-page")).toBe("output");
        const notice = document.querySelector<HTMLElement>('[data-tour="build-tutorial-notice"]');
        expect(notice?.getAttribute("role")).toBe("status");

        fireEvent.click(startButton());

        expect(onTutorialCommit).toHaveBeenCalledTimes(1);
        expect(onCancel).toHaveBeenCalledTimes(1);
        expect(onCommit).not.toHaveBeenCalled();
    });

    it("ends the tour even when preflight would block a real build", async () => {
        const { onCommit, onCancel, onTutorialCommit } = renderDialog({
            tutorial: true,
            findings: [blockingFinding],
        });
        // Wait for preflight to answer: the rail marks the blocking section with a dot.
        await waitFor(() => expect(document.querySelector('nav [role="img"]')).not.toBeNull());

        fireEvent.click(startButton());

        expect(onTutorialCommit).toHaveBeenCalledTimes(1);
        expect(onCancel).toHaveBeenCalledTimes(1);
        expect(onCommit).not.toHaveBeenCalled();
        // A normal commit would have redirected to the blocking section instead of ending here.
        expect(dialogRoot().getAttribute("data-build-page")).toBe("output");
    });

    it("still sends a normal build to the page that is blocking it", async () => {
        const { onCommit } = renderDialog({ findings: [blockingFinding] });
        await waitFor(() => expect(document.querySelector('nav [role="img"]')).not.toBeNull());

        fireEvent.click(startButton());

        expect(onCommit).not.toHaveBeenCalled();
        expect(dialogRoot().getAttribute("data-build-page")).toBe("targets");
    });
});
