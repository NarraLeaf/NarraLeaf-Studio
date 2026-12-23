import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, send } = vi.hoisted(() => ({ invoke: vi.fn(), send: vi.fn() }));

vi.mock("electron", () => ({
    ipcRenderer: { invoke, send, on: vi.fn(), off: vi.fn() },
    webUtils: { getPathForFile: vi.fn(() => "") },
}));

import { IPCEventType } from "@shared/types/ipcEvents";
import { Namespace } from "@shared/types/ipc";
import { WindowAppType } from "@shared/types/window";
import { DEV_MODE_CHANNELS } from "./devModeChannels";
import { isChannelOpenToWindow } from "./permissions";
import type { AppWindow } from "./appWindow";

const RENDERER_ROOT = path.resolve(__dirname, "../../../../../renderer");

/**
 * Modules outside `apps/dev-mode` that run in a Dev Mode window and call the bridge themselves:
 * the frame every Studio window is drawn in, and the pieces of the editor a preview borrows.
 *
 * Named rather than discovered. A shared module may hold a call only a workspace reaches, and
 * whether a preview reaches it is not something a search can tell.
 */
const SHARED_MODULES_A_PREVIEW_RUNS = [
    "lib/renderApp.tsx",
    "lib/app/errorHandling/AppCrashScreen.tsx",
    "lib/app/errorHandling/CriticalErrorBoundary.tsx",
    "lib/app/errorHandling/crashRecovery.ts",
    "lib/app/hooks/useWindowControls.ts",
    "lib/app/hooks/useWindowFullscreen.ts",
    "lib/components/announcers/RenderingStatusAnnouncer.tsx",
    "lib/i18n/bootstrap.ts",
    "lib/ui-editor/blueprint-runtime/useBlueprintBreakpoints.ts",
];

function sourcesUnder(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            return sourcesUnder(full);
        }
        return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
    });
}

/** Every `getInterface().a.b.c` in a source file, as `a.b.c`, wherever the line breaks fall. */
function bridgeCallsIn(source: string): string[] {
    const calls: string[] = [];
    for (const match of source.matchAll(/getInterface\(\)((?:\s*\??\.\s*[A-Za-z_$][\w$]*)+)/g)) {
        calls.push(match[1]!.replace(/[\s?]/g, "").replace(/^\./, ""));
    }
    return calls;
}

function channelName(wireName: unknown): string {
    return String(wireName).replace(`${Namespace.NarraLeafStudio}:`, "");
}

describe("the channels a Dev Mode window is answered on", () => {
    beforeEach(() => {
        invoke.mockReset();
        invoke.mockResolvedValue({ success: true, data: undefined });
        send.mockReset();
    });

    /**
     * The list is only right if it holds everything a preview asks for, and a channel missing from
     * it shows as a refusal in whichever part of a playtest uses it - a save that does not land, a
     * debugger that stays empty. So the Dev Mode sources are read here and each bridge call in
     * them is made against the real preload, to see which channel it lands on.
     */
    it("holds every channel the Dev Mode sources call", async () => {
        const { IPCInterface } = await import("../../../../preload/ipc/interface");
        const files = [
            ...sourcesUnder(path.join(RENDERER_ROOT, "apps/dev-mode")),
            ...SHARED_MODULES_A_PREVIEW_RUNS.map(file => path.join(RENDERER_ROOT, file)),
        ];
        const missing: string[] = [];
        const reached = new Set<string>();

        for (const file of files) {
            for (const call of new Set(bridgeCallsIn(readFileSync(file, "utf-8")))) {
                let target: unknown = IPCInterface;
                let name = "";
                for (const segment of call.split(".")) {
                    if (typeof target === "function" || target === null || typeof target !== "object") {
                        break;
                    }
                    name = segment;
                    target = (target as Record<string, unknown>)[segment];
                }
                // A listener is main speaking to the page, and a namespace is not a call.
                if (typeof target !== "function" || /^on[A-Z]/.test(name)) {
                    continue;
                }
                invoke.mockClear();
                send.mockClear();
                await Promise.resolve((target as (...args: unknown[]) => unknown)()).catch(() => undefined);
                const channels = [...invoke.mock.calls, ...send.mock.calls].map(args => channelName(args[0]));
                expect(channels, `${call} in ${path.relative(RENDERER_ROOT, file)} reached no channel`).not.toEqual([]);
                for (const channel of channels) {
                    reached.add(channel);
                    if (!DEV_MODE_CHANNELS.has(channel as IPCEventType)) {
                        missing.push(`${channel} (${call} in ${path.relative(RENDERER_ROOT, file)})`);
                    }
                }
            }
        }

        expect(missing).toEqual([]);
        // The search found the calls it exists to find, rather than passing over an empty set.
        expect(reached.size).toBeGreaterThan(40);
        expect(reached).toContain(IPCEventType.devModeSaveWrite);
        expect(reached).toContain(IPCEventType.appTerminate);
    });

    /** Read through a held reference (`observeGlobalSettings`), which the search above cannot follow. */
    it("holds the settings read a preview makes through a held reference", () => {
        expect(DEV_MODE_CHANNELS.has(IPCEventType.appGlobalStateGet)).toBe(true);
    });

    /**
     * What a preview is not answered on, by example: writing the project, opening or building
     * one, reaching a server, acting as a plugin, and reading every setting at once.
     */
    it("leaves a preview out of what only an editor does", () => {
        const preview = { getWindowType: () => WindowAppType.DevMode } as unknown as AppWindow;
        const workspace = { getWindowType: () => WindowAppType.Workspace } as unknown as AppWindow;
        const closed = [
            IPCEventType.fsRequestWrite,
            IPCEventType.fsDeleteFile,
            IPCEventType.fsRequestReadDir,
            IPCEventType.appGlobalStateGetAll,
            IPCEventType.appGlobalStateDelete,
            IPCEventType.appOpenExternal,
            IPCEventType.devModeLaunch,
            IPCEventType.devModeDataReset,
            IPCEventType.workspaceLaunch,
            IPCEventType.gameBuildStart,
            IPCEventType.vcsPush,
            IPCEventType.privilegedFsCall,
            IPCEventType.privilegedBashExecute,
        ];
        for (const channel of closed) {
            expect(isChannelOpenToWindow(preview, channel), channel).toBe(false);
            expect(isChannelOpenToWindow(workspace, channel), channel).toBe(true);
        }
    });
});
