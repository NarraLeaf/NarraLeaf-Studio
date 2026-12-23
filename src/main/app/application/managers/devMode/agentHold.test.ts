import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "@/app/app";
import { DEV_MODE_AGENT_HIDDEN_IDLE_MS, DEV_MODE_AGENT_IDLE_MS, DevModeAgentErrorCode, type DevModeEntry } from "@shared/types/devMode";
import { IPCEventType } from "@shared/types/ipcEvents";
import { DevModeManager } from "./DevModeManager";
import type { DevModeBundleLoadContext, DevModeBundleSource } from "./pipeline/types";

/**
 * A Dev Mode session an agent's play-test opened: shown without taking the focus, kept running when
 * the author closes its window, handed back by the author's own launch, and stopped after five minutes without a call.
 */

let root: string;
let devMode: DevModeManager;
let launched: { window: FakeWindow; appear: string }[];
/** What the project's workspace window was sent. */
let workspaceEvents: { type: IPCEventType; payload: unknown }[];

const SURFACE_ENTRY: DevModeEntry = { kind: "surface", surfaceId: "main" };
const STORY_ENTRY: DevModeEntry = { kind: "story", storyId: "story-1", sceneId: "scene-1" };

const bundleSource: DevModeBundleSource = {
    kind: "recording",
    async load(context: DevModeBundleLoadContext) {
        return {
            bundleId: context.bundleId,
            revision: context.revision,
            timestamp: new Date().toISOString(),
            ui: {},
        } as never;
    },
};

type FakeWindow = {
    closed: boolean;
    hiddenByGuard: number;
    shown: number;
    throttled: boolean;
    sent: { type: IPCEventType; payload: unknown }[];
    requestClose(): boolean;
    isClosed(): boolean;
};

function fakeWindow(): FakeWindow {
    const closeHandlers: (() => void)[] = [];
    let guard: (() => boolean) | null = null;
    const window = {
        closed: false,
        hiddenByGuard: 0,
        shown: 0,
        throttled: true,
        sent: [] as FakeWindow["sent"],
        isClosed: () => window.closed,
        isDestroyed: () => window.closed,
        show: () => {
            window.shown += 1;
        },
        win: {
            focus: () => undefined,
            on: () => undefined,
            once: () => undefined,
            isVisible: () => false,
            isFullScreen: () => false,
            hide: () => {
                window.hiddenByGuard += 1;
            },
            isDestroyed: () => window.closed,
            destroy: () => undefined,
            webContents: {
                getBackgroundThrottling: () => window.throttled,
                setBackgroundThrottling: (value: boolean) => {
                    window.throttled = value;
                },
            },
        },
        onClose: (handler: () => void) => closeHandlers.push(handler),
        onReady: (handler: () => void) => handler(),
        setCloseGuard: (next: () => boolean) => {
            guard = next;
        },
        /** The author's close box: true when the guard swallowed it. */
        requestClose: () => guard?.() ?? false,
        sendIpcEvent: (type: IPCEventType, payload: unknown) => window.sent.push({ type, payload }),
        forceClose: () => {
            window.closed = true;
            for (const handler of closeHandlers) handler();
        },
    };
    return window as unknown as FakeWindow;
}

function fakeApp(): App {
    const noop = () => undefined;
    return {
        logger: { info: noop, warn: noop, error: noop, debug: noop },
        isQuitting: () => false,
        windowManager: { getWindows: () => [] },
        findWorkspaceForProject: () => ({
            sendIpcEvent: (type: IPCEventType, payload: unknown) => workspaceEvents.push({ type, payload }),
        }),
        getGlobalState: () => ({ get: () => undefined }),
        projectTrustManager: { isTrusted: () => true },
        getProjectSessionLockManager: () => ({ heldElsewhere: () => null }),
        launchDevMode: async (_props: unknown, _options: unknown, extra: { appear?: string } = {}) => {
            const window = fakeWindow();
            launched.push({ window, appear: extra.appear ?? "front" });
            return window;
        },
    } as unknown as App;
}

function holdEvents(window: FakeWindow): unknown[] {
    return window.sent.filter(event => event.type === IPCEventType.devModeAgentHoldChanged).map(event => event.payload);
}

beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nl-devmode-agent-hold-")));
    fs.writeFileSync(path.join(root, "project.json"), JSON.stringify({ name: "agent-hold" }));
    launched = [];
    workspaceEvents = [];
    devMode = new DevModeManager(fakeApp(), bundleSource);
});

afterEach(async () => {
    vi.useRealTimers();
    await devMode.stop(root).catch(() => undefined);
    fs.rmSync(root, { recursive: true, force: true });
});

describe("a Dev Mode session an agent opened", () => {
    it("opens its window without taking the focus and tells the window it is held", async () => {
        await expect(devMode.launch(root, SURFACE_ENTRY, { agent: true })).resolves.toBe("running");

        expect(launched).toHaveLength(1);
        expect(launched[0].appear).toBe("behind");
        expect(devMode.isAgentHeld(root)).toBe(true);
        expect(holdEvents(launched[0].window)).toEqual([{ held: true }]);
    });

    it("opens its window off screen when the author does not follow the agent", async () => {
        await devMode.launch(root, SURFACE_ENTRY, { agent: true, hidden: true });

        expect(launched[0].appear).toBe("hidden");
    });

    it("names the agent's client to the window", async () => {
        await devMode.launch(root, SURFACE_ENTRY, { agent: true, client: "Claude Code" });

        expect(holdEvents(launched[0].window)).toEqual([{ held: true, client: "Claude Code" }]);
    });

    it("an author's launch opens a visible window that is not held", async () => {
        await devMode.launch(root, SURFACE_ENTRY);

        expect(launched[0].appear).toBe("front");
        expect(devMode.isAgentHeld(root)).toBe(false);
        expect(holdEvents(launched[0].window)).toEqual([]);
    });

    it("hides rather than closes when the author closes its window", async () => {
        await devMode.launch(root, SURFACE_ENTRY, { agent: true });
        const { window } = launched[0];

        expect(window.requestClose()).toBe(true);

        expect(window.hiddenByGuard).toBe(1);
        expect(window.isClosed()).toBe(false);
        expect(devMode.getStatus(root)).toBe("running");
    });

    it("can be shown without letting go of it", async () => {
        await devMode.launch(root, SURFACE_ENTRY, { agent: true });

        expect(devMode.reveal(root)).toBe(true);

        expect(launched[0].window.shown).toBe(1);
        expect(devMode.isAgentHeld(root)).toBe(true);
    });

    it("is handed back by the author's launch in place, and stops hiding on close", async () => {
        await devMode.launch(root, STORY_ENTRY, { agent: true });
        const { window } = launched[0];

        await devMode.launch(root, STORY_ENTRY);

        expect(launched).toHaveLength(1);
        expect(devMode.isAgentHeld(root)).toBe(false);
        expect(holdEvents(window)).toEqual([{ held: true }, { held: false }]);
        // The close goes to the game's blueprints again rather than being turned into a hide.
        window.requestClose();
        expect(window.hiddenByGuard).toBe(0);
    });

    it.each([STORY_ENTRY, SURFACE_ENTRY])("leaves a window the author is playing in alone ($kind)", async entry => {
        await devMode.launch(root, STORY_ENTRY);
        const { window } = launched[0];
        const refusal = { code: DevModeAgentErrorCode.authorSession };

        await expect(devMode.launch(root, entry, { agent: true })).rejects.toMatchObject(refusal);
        await expect(devMode.stop(root, { agent: true })).rejects.toMatchObject(refusal);
        await expect(devMode.agentControl(root, { kind: "advance", steps: 1 })).rejects.toMatchObject(refusal);
        await expect(devMode.agentControl(root, { kind: "state", settle: true })).rejects.toMatchObject(refusal);

        expect(launched).toHaveLength(1);
        expect(window.isClosed()).toBe(false);
        expect(devMode.isAgentHeld(root)).toBe(false);
        expect(devMode.getStatus(root)).toBe("running");
        expect(holdEvents(window)).toEqual([]);
    });

    it("may be stopped by the agent that holds it, and started again", async () => {
        await devMode.launch(root, SURFACE_ENTRY, { agent: true });
        await expect(devMode.stop(root, { agent: true })).resolves.toBe("idle");
        await expect(devMode.launch(root, SURFACE_ENTRY, { agent: true })).resolves.toBe("running");
    });

    it("keeps painting while covered", async () => {
        await devMode.launch(root, STORY_ENTRY, { agent: true });
        launched[0].window.throttled = true;

        await devMode.launch(root, STORY_ENTRY, { agent: true });

        expect(launched[0].window.throttled).toBe(false);
    });

    it("is handed to the author when they take it over, and the workspace is told", async () => {
        await devMode.launch(root, SURFACE_ENTRY, { agent: true });
        const { window } = launched[0];

        expect(devMode.takeOverFromAgent(root)).toBe(true);

        expect(devMode.isAgentHeld(root)).toBe(false);
        expect(holdEvents(window).at(-1)).toEqual({ held: false, takenOver: true });
        expect(window.shown).toBe(1);
        expect(workspaceEvents.filter(event => event.type === IPCEventType.devModeAgentTakenOver)).toHaveLength(1);
        // The author's now: closing goes to the game's blueprints again instead of hiding.
        window.requestClose();
        expect(window.hiddenByGuard).toBe(0);
        // A second press finds nothing to take.
        expect(devMode.takeOverFromAgent(root)).toBe(false);
    });

    it("tells the window it was taken over, and is handed back to the agent from there", async () => {
        await devMode.launch(root, SURFACE_ENTRY, { agent: true, client: "Claude Code" });
        const { window } = launched[0];
        devMode.takeOverFromAgent(root);

        expect(holdEvents(window).at(-1)).toEqual({ held: false, takenOver: true, client: "Claude Code" });

        expect(devMode.handBackToAgent(root)).toBe(true);

        expect(devMode.isAgentHeld(root)).toBe(true);
        expect(holdEvents(window).at(-1)).toEqual({ held: true, client: "Claude Code" });
        expect(workspaceEvents.filter(event => event.type === IPCEventType.devModeAgentHandedBack)).toHaveLength(1);
        // Held again: the author's close hides it, and nothing is left to hand back.
        expect(window.requestClose()).toBe(true);
        expect(window.hiddenByGuard).toBe(1);
        expect(devMode.handBackToAgent(root)).toBe(false);
    });

    it("stops offering the hand-back once the author resumes the agent another way", async () => {
        await devMode.launch(root, SURFACE_ENTRY, { agent: true });
        const { window } = launched[0];
        devMode.takeOverFromAgent(root);

        devMode.endTakeover(root);

        expect(holdEvents(window).at(-1)).toEqual({ held: false });
        expect(devMode.isAgentHeld(root)).toBe(false);
        expect(devMode.handBackToAgent(root)).toBe(false);
    });

    it("an author's taken-over session has no idle limit", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        await devMode.launch(root, SURFACE_ENTRY, { agent: true });
        devMode.takeOverFromAgent(root);

        await vi.advanceTimersByTimeAsync(DEV_MODE_AGENT_IDLE_MS * 2);

        expect(launched[0].window.isClosed()).toBe(false);
    });

    it("is stopped after five minutes without a play-test call, and every call restarts the clock", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        await devMode.launch(root, SURFACE_ENTRY, { agent: true });
        const { window } = launched[0];

        await vi.advanceTimersByTimeAsync(DEV_MODE_AGENT_IDLE_MS - 1000);
        // Refused (the fake window does not answer), but a call all the same.
        await devMode.agentControl(root, { kind: "state" }).catch(() => undefined);
        await vi.advanceTimersByTimeAsync(DEV_MODE_AGENT_IDLE_MS - 1000);
        expect(window.isClosed()).toBe(false);

        await vi.advanceTimersByTimeAsync(2000);
        expect(window.isClosed()).toBe(true);
        expect(devMode.getStatus(root)).toBe("idle");
    });

    it("stops a hidden agent session sooner once the author closes its window", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        await devMode.launch(root, SURFACE_ENTRY, { agent: true });
        const { window } = launched[0];

        expect(window.requestClose()).toBe(true);
        expect(window.hiddenByGuard).toBe(1);
        await vi.advanceTimersByTimeAsync(DEV_MODE_AGENT_HIDDEN_IDLE_MS - 1000);
        expect(window.isClosed()).toBe(false);
        await vi.advanceTimersByTimeAsync(1000);
        expect(window.isClosed()).toBe(true);
        expect(devMode.getStatus(root)).toBe("idle");
    });

    it("an author's session has no idle limit", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        await devMode.launch(root, SURFACE_ENTRY);

        await vi.advanceTimersByTimeAsync(DEV_MODE_AGENT_IDLE_MS * 2);

        expect(launched[0].window.isClosed()).toBe(false);
    });
});
