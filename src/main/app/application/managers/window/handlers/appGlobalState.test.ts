import { describe, expect, it } from "vitest";
import { ONBOARDING_VERSION } from "@shared/constants/onboarding";
import { TUTORIAL_STATE_KEY, TUTORIAL_VERSION } from "@shared/constants/tutorial";
import { blueprintBreakpointsStateKey } from "@shared/types/blueprint/breakpoints";
import { WindowAppType } from "@shared/types/window";
import { windowsToldOfState } from "../../../utils/windowStateReach";
import type { AppWindow } from "../appWindow";
import {
    AppGlobalStateDeleteHandler,
    AppGlobalStateGetAllHandler,
    AppGlobalStateGetHandler,
    AppGlobalStateSetHandler,
} from "./appAction";

/**
 * The keys a window may not write.
 *
 * Every window can reach the global-state handlers - the IPC registry is one for the whole process -
 * and three keys in that store decide whose credential a request carries and where it goes: the
 * server sign-ins (whose `authUrl` is where a stored token is presented), the sealed tokens, and the
 * record of which project uses which sign-in. A renderer that could write any of them could answer
 * the sign-in question for itself or send a token wherever it liked, so only the main process writes
 * them. The sealed tokens do not cross to a renderer at all.
 */

function makeWindow(
    initial: Record<string, unknown>,
    kind: WindowAppType = WindowAppType.Workspace,
    projectPath = "D:/games/first",
) {
    const store = new Map<string, unknown>(Object.entries(initial));
    const written: string[] = [];
    const app = {
        logger: { warn: () => undefined },
        globalState: {
            get: (key: string) => store.get(key),
            has: (key: string) => store.has(key),
            raw: () => Object.fromEntries(store),
        },
        setGlobalStateAndBroadcast: (key: string, value: unknown) => {
            written.push(key);
            store.set(key, value);
        },
        deleteGlobalStateAndBroadcast: (key: string) => {
            written.push(`-${key}`);
            store.delete(key);
        },
    };
    const window = {
        app,
        getWindowType: () => kind,
        getProps: () => ({ projectPath }),
        isClosed: () => false,
    } as unknown as AppWindow;
    return { window, store, written };
}

const SESSIONS = [{ remoteOrigin: "lore://team.example.lan:41337", authUrl: "https://team.example.lan:54080" }];

describe("keys only the main process writes", () => {
    it.each([
        "versionControl.serverSessions",
        "versionControl.serverTokens",
        "versionControl.serverSessionProjects",
    ])("refuses to set %s from a window", key => {
        const { window, written } = makeWindow({});
        const result = new AppGlobalStateSetHandler().handle(window, { key: key as never, value: [] as never });
        expect(result.success).toBe(false);
        expect(written).toEqual([]);
    });

    it("refuses to delete them, and says which were refused", () => {
        const { window, store } = makeWindow({
            "versionControl.serverSessions": SESSIONS,
            "versionControl.serverSessionProjects": [],
            "app.theme": "dark",
        });
        const result = new AppGlobalStateDeleteHandler().handle(window, {
            keys: ["versionControl.serverSessions", "versionControl.serverSessionProjects", "app.theme"],
        });
        expect(result.success && result.data).toEqual({
            deleted: ["app.theme"],
            refused: ["versionControl.serverSessions", "versionControl.serverSessionProjects"],
        });
        expect(store.get("versionControl.serverSessions")).toEqual(SESSIONS);
    });

    it("still lets a window set an ordinary preference", () => {
        const { window, written } = makeWindow({});
        const result = new AppGlobalStateSetHandler().handle(window, { key: "app.theme" as never, value: "dark" as never });
        expect(result.success).toBe(true);
        expect(written).toEqual(["app.theme"]);
    });
});

describe("the first-run setup marker", () => {
    it("lets a window record that setup is over", () => {
        const { window, store } = makeWindow({});
        const result = new AppGlobalStateSetHandler().handle(window, { key: "app.onboardingVersion", value: ONBOARDING_VERSION });
        expect(result.success).toBe(true);
        expect(store.get("app.onboardingVersion")).toBe(ONBOARDING_VERSION);
    });

    it("refuses to move it back or to delete it, so no window can replay setup", () => {
        const { window, store, written } = makeWindow({ "app.onboardingVersion": ONBOARDING_VERSION });
        for (const value of [0, ONBOARDING_VERSION - 1, "1"]) {
            expect(new AppGlobalStateSetHandler().handle(window, { key: "app.onboardingVersion", value: value as never }).success).toBe(false);
        }
        const deleted = new AppGlobalStateDeleteHandler().handle(window, { keys: ["app.onboardingVersion"] });
        expect(deleted.success && deleted.data).toEqual({ deleted: [], refused: ["app.onboardingVersion"] });
        expect(written).toEqual([]);
        expect(store.get("app.onboardingVersion")).toBe(ONBOARDING_VERSION);
    });
});

describe("the tutorial offer marker", () => {
    it("lets a window record that the offer was answered", () => {
        const { window, store } = makeWindow({});
        const result = new AppGlobalStateSetHandler().handle(window, { key: TUTORIAL_STATE_KEY, value: TUTORIAL_VERSION });
        expect(result.success).toBe(true);
        expect(store.get(TUTORIAL_STATE_KEY)).toBe(TUTORIAL_VERSION);
    });

    it("refuses to move it back or to delete it, so the offer is not replayed", () => {
        const { window, store, written } = makeWindow({ [TUTORIAL_STATE_KEY]: TUTORIAL_VERSION });
        for (const value of [0, TUTORIAL_VERSION - 1, "1"]) {
            expect(new AppGlobalStateSetHandler().handle(window, { key: TUTORIAL_STATE_KEY, value: value as never }).success).toBe(false);
        }
        const deleted = new AppGlobalStateDeleteHandler().handle(window, { keys: [TUTORIAL_STATE_KEY] });
        expect(deleted.success && deleted.data).toEqual({ deleted: [], refused: [TUTORIAL_STATE_KEY] });
        expect(written).toEqual([]);
        expect(store.get(TUTORIAL_STATE_KEY)).toBe(TUTORIAL_VERSION);
    });
});

describe("keys that never reach a window", () => {
    it("reads the sealed tokens as unset", () => {
        const { window } = makeWindow({ "versionControl.serverTokens": { "lore://x": "c2VhbGVk" } });
        const result = new AppGlobalStateGetHandler().handle(window, { key: "versionControl.serverTokens" as never });
        expect(result.success && result.data.value).toBeUndefined();
    });

    it("leaves them out of the whole store, and keeps everything else", () => {
        const { window } = makeWindow({
            "versionControl.serverTokens": { "lore://x": "c2VhbGVk" },
            "versionControl.serverSessions": SESSIONS,
        });
        const result = new AppGlobalStateGetAllHandler().handle(window);
        const settings = result.success ? (result.data.settings as Record<string, unknown>) : {};
        expect(settings).not.toHaveProperty("versionControl.serverTokens");
        // The sign-ins themselves are not secret - Settings lists them - so they are still read.
        expect(settings["versionControl.serverSessions"]).toEqual(SESSIONS);
    });
});

/**
 * A Dev Mode window's page runs the game beside Studio's frame, and the store is not the game's.
 * A preview is told the eight settings that frame is drawn and worded from, keeps its own
 * project's breakpoints there, and reaches nothing else in it.
 */
describe("what a Dev Mode window reaches in the store", () => {
    const OWN = blueprintBreakpointsStateKey("D:/games/first");
    const OTHER = blueprintBreakpointsStateKey("D:/games/second");
    const TABLE = { version: 1, breakpoints: [{ blueprintId: "b", graphId: "g", nodeId: "n", enabled: true }] };

    function preview(initial: Record<string, unknown>) {
        return makeWindow(initial, WindowAppType.DevMode, "D:/games/first");
    }

    function read(window: AppWindow, key: string): unknown {
        const result = new AppGlobalStateGetHandler().handle(window, { key: key as never });
        return result.success ? result.data.value : "REFUSED";
    }

    it("is told the settings its frame is drawn from, and its own breakpoints", () => {
        const { window } = preview({ "app.language": "ja", "ui.zoomPercent": 125, [OWN]: TABLE });
        expect(read(window, "app.language")).toBe("ja");
        expect(read(window, "ui.zoomPercent")).toBe(125);
        expect(read(window, OWN)).toEqual(TABLE);
    });

    it("reads everything else as unset, where a workspace reads it", () => {
        const stored = {
            "app.recentProjects": [{ path: "D:/games/second" }],
            "versionControl.serverSessions": SESSIONS,
            "network.downloadRewrites": [{ from: "a", to: "b" }],
            [OTHER]: TABLE,
        };
        const { window } = preview(stored);
        const { window: workspace } = makeWindow(stored);
        for (const key of Object.keys(stored)) {
            expect(read(window, key), key).toBeUndefined();
            expect(read(workspace, key), key).toEqual(stored[key as keyof typeof stored]);
        }
    });

    it("sets its own project's breakpoints, as the table they parse to", () => {
        const { window, store, written } = preview({});
        expect(new AppGlobalStateSetHandler().handle(window, { key: OWN as never, value: TABLE as never }).success).toBe(true);
        expect(store.get(OWN)).toEqual(TABLE);

        // Whatever else is sent under that name is stored as the table it reads as: none.
        expect(new AppGlobalStateSetHandler().handle(window, { key: OWN as never, value: "x".repeat(4096) as never }).success).toBe(true);
        expect(store.get(OWN)).toEqual({ version: 1, breakpoints: [] });
        expect(written).toEqual([OWN, OWN]);
    });

    it("sets nothing else: not a setting it is told, not another project's breakpoints", () => {
        const { window, store, written } = preview({ "app.language": "ja" });
        for (const key of ["app.language", "app.developerMode", "network.downloadRewrites", "app.theme", OTHER]) {
            const result = new AppGlobalStateSetHandler().handle(window, { key: key as never, value: "x" as never });
            expect(result.success, key).toBe(false);
        }
        expect(written).toEqual([]);
        expect(store.get("app.language")).toBe("ja");
    });

    it("hears a change only to what it would be told", () => {
        const { window } = preview({});
        const { window: workspace } = makeWindow({});
        const windows = [window, workspace];
        expect(windowsToldOfState(windows, "ui.accentColor")).toEqual([window, workspace]);
        expect(windowsToldOfState(windows, OWN)).toEqual([window, workspace]);
        expect(windowsToldOfState(windows, "versionControl.serverSessions")).toEqual([workspace]);
        expect(windowsToldOfState(windows, "app.recentProjects")).toEqual([workspace]);
        expect(windowsToldOfState(windows, OTHER)).toEqual([workspace]);
    });
});
