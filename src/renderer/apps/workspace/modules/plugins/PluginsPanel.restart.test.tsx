// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SaveStatusService } from "@/lib/workspace/services/autosave/SaveStatusService";
import { PluginsPanel } from "./PluginsPanel";

const status = new SaveStatusService();
const context = { services: { get: (id: string) => {
    if (id === "saveStatus") return status;
    throw new Error(`No service ${id}`);
} } };
let changed: () => void;
let restart: () => Promise<void>;

vi.mock("../../context", () => ({ useWorkspace: () => ({ context }) }));
vi.mock("../../hooks/useWorkspaceFrozen", () => ({ useWorkspaceFrozen: () => false }));
vi.mock("./useWorkspacePluginActivity", () => ({ useWorkspacePluginActivity: () => ({}) }));
vi.mock("./useProjectDependencyRows", () => ({ useProjectDependencyRows: () => ({ unavailable: 0 }) }));
vi.mock("../project/ProjectPanel", () => ({ ProjectPanel: () => null, escapeLeavesSubPage: () => false }));
vi.mock("@/lib/plugins/pluginRuntime", () => ({}));
vi.mock("./DependencyInstallScreen", () => ({ DependencyInstallScreen: () => null }));
vi.mock("./PluginDetailsPage", () => ({ PluginDetailsPage: () => null }));
vi.mock("@/lib/plugins/ui/usePluginCatalog", () => ({
    filterInstalled: () => [],
    filterStore: () => [],
    usePluginCatalog: ({ onChanged }: { onChanged: () => void }) => {
        changed = onChanged;
        return {
            plugins: [], task: { status: "idle" },
            runTask: (_message: string, action: () => Promise<void>) => { restart = action; },
        };
    },
}));
vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({ t: (key: string) => key, locale: "en" }),
}));

afterEach(() => {
    vi.unstubAllGlobals();
    cleanup();
    status.dispose();
});

it("keeps the workspace on a failed save and reloads after a successful retry", async () => {
    const unregister = status.registerPendingEdit(() => false);
    render(<PluginsPanel panelId="plugins" />);
    act(() => changed());
    fireEvent.click(screen.getByText("plugins.workspace.restart"));
    const reload = vi.fn();
    vi.stubGlobal("window", { location: { reload } });
    await expect(restart()).rejects.toThrow("workspace.shell.save.failedTitle");
    expect(reload).not.toHaveBeenCalled();
    unregister();
    await restart();
    expect(reload).toHaveBeenCalledOnce();
});
