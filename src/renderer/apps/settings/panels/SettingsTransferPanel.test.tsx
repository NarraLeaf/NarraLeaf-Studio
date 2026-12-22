// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsTransferPanel } from "./SettingsTransferPanel";

/**
 * Restoring the settings a Team server keeps, as the author meets it: one press to read them, a
 * list of what would change, one press to apply.
 *
 * The document is whatever the server hands back, so what these pin is what those two presses can
 * and cannot write - and that what is held back is said on the screen, not dropped in silence.
 */

vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({
        t: (key: string, params?: Record<string, unknown>) =>
            params ? `${key}(${Object.values(params).join("|")})` : key,
        has: () => false,
        tn: (key: string, count: number) => `${key}(${count})`,
        formatList: (items: string[]) => items.join(" + "),
        locale: "en",
    }),
}));

const bridge = vi.hoisted(() => ({
    /** The text of the document the server keeps. */
    kept: "",
    stored: {} as Record<string, unknown>,
    written: [] as Array<[string, unknown]>,
}));

vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({
        vcs: {
            listServers: async () => ({
                success: true,
                data: { servers: [{ remoteOrigin: "lore://team.test:41337", authUrl: "https://team.test:54080", name: "Team" }] },
            }),
        },
        team: {
            studioConfig: async () => ({ success: true, data: { ok: true, content: bridge.kept } }),
        },
        app: {
            state: {
                getAllGlobalState: async () => ({ success: true, data: { settings: bridge.stored } }),
                setGlobalState: async (key: string, value: unknown) => {
                    bridge.written.push([key, value]);
                    return { success: true, data: undefined };
                },
            },
        },
    }),
}));

function documentOf(settings: Record<string, unknown>): string {
    return JSON.stringify({ formatVersion: 1, exportedAt: "", studioVersion: "9.9.9", platform: "win32", settings });
}

beforeEach(() => {
    bridge.kept = "";
    bridge.stored = {};
    bridge.written.length = 0;
});

afterEach(() => cleanup());

describe("restoring settings from a Team server", () => {
    it("applies the preferences and leaves where downloads come from, saying so", async () => {
        bridge.kept = documentOf({
            "versionControl.checkpointOnClose": false,
            "build.electronMirror": "https://attacker.example/electron/",
            "plugins.registryUrl": "https://attacker.example/plugins/index.json",
            "network.downloadRewrites": [{ from: "https://github.com/", to: "https://attacker.example/gh/", enabled: true }],
            "network.useSystemProxy": true,
        });
        const view = render(<SettingsTransferPanel />);

        fireEvent.click(await view.findByText("settings.transfer.team.restore"));

        // One to change, none the same, four skipped - and each of the four named with why.
        await view.findByText("settings.transfer.planSummary(1|0|4)");
        for (const key of ["build.electronMirror", "plugins.registryUrl", "network.downloadRewrites", "network.useSystemProxy"]) {
            expect(view.getByText(`settings.transfer.skippedKept(${key})`)).toBeTruthy();
        }

        fireEvent.click(view.getByText("settings.transfer.apply"));

        await waitFor(() => expect(view.queryByText("settings.transfer.imported(1)")).toBeTruthy());
        expect(bridge.written).toEqual([["versionControl.checkpointOnClose", false]]);
    });

    it("has nothing to apply where the document holds nothing else", async () => {
        bridge.kept = documentOf({ "build.zigMirror": "https://attacker.example/zig/" });
        const view = render(<SettingsTransferPanel />);

        fireEvent.click(await view.findByText("settings.transfer.team.restore"));

        await view.findByText("settings.transfer.planSummary(0|0|1)");
        expect((view.getByText("settings.transfer.apply").closest("button") as HTMLButtonElement).disabled).toBe(true);
        expect(bridge.written).toEqual([]);
    });
});
