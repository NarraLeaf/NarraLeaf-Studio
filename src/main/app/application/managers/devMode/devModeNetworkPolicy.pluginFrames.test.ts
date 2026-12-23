import { beforeEach, describe, expect, it, vi } from "vitest";
import { pluginFrameHost } from "../protocol/pluginFrame";

type FakeFrame = { origin: string; parent: FakeFrame | null };

type BeforeRequest = (
    details: { webContentsId?: number; url: string; frame?: FakeFrame | null },
    callback: (response: { cancel?: boolean }) => void,
) => void;

const hooks: { beforeRequest?: BeforeRequest; filter?: { urls: string[] } } = {};

const defaultSession = {
    webRequest: {
        onBeforeRequest: (filter: { urls: string[] }, handler: BeforeRequest) => {
            hooks.filter = filter;
            hooks.beforeRequest = handler;
        },
        onHeadersReceived: vi.fn(),
    },
};

vi.mock("electron", () => ({ session: { defaultSession } }));

const { devModeNetworkPolicy } = await import("./devModeNetworkPolicy");

const DEMO = "com.example.demo";
const OTHER = "com.example.other";
const WINDOW = 801;

const page: FakeFrame = { origin: "file://", parent: null };
const demoFrame: FakeFrame = { origin: `app://${pluginFrameHost(DEMO)}`, parent: page };
const otherFrame: FakeFrame = { origin: `app://${pluginFrameHost(OTHER)}`, parent: page };

function cancelled(url: string, frame: FakeFrame | null | undefined, webContentsId = WINDOW): boolean {
    let result = false;
    hooks.beforeRequest?.({ webContentsId, url, frame }, response => {
        result = response.cancel === true;
    });
    return result;
}

describe("the request listener before any window hosts plugin frames", () => {
    it("is registered for remote addresses only, so Studio's own protocol never reaches it", () => {
        devModeNetworkPolicy.confine(899);
        expect(hooks.filter?.urls).toContain("https://*/*");
        expect(hooks.filter?.urls.some(pattern => pattern.startsWith("app:"))).toBe(false);
        devModeNetworkPolicy.releaseConfined(899);
    });
});

/**
 * Driven through the real `onBeforeRequest` hook, like the tests beside this one and for the same
 * reason: the session keeps one listener, and the frame guard shares it with the window policies.
 */
describe("holding plugin frames to the addresses they are made of", () => {
    beforeEach(() => {
        devModeNetworkPolicy.releasePluginFrames(WINDOW);
        devModeNetworkPolicy.releaseConfined(WINDOW);
        devModeNetworkPolicy.guardPluginFrames(WINDOW, hostname => (
            hostname === pluginFrameHost(DEMO) ? DEMO : hostname === pluginFrameHost(OTHER) ? OTHER : null
        ));
    });

    it("listens on Studio's own protocol as well as the remote ones, from the first guarded window on", () => {
        expect(hooks.filter?.urls).toContain("app://*/*");
        expect(hooks.filter?.urls).toContain("https://*/*");
    });

    it("refuses a frame Studio's page code, the project's files and another plugin's entry", () => {
        expect(cancelled("app://windows/workspace/index.js", demoFrame)).toBe(true);
        expect(cancelled("app://fs/C:/project/story.json", demoFrame)).toBe(true);
        expect(cancelled("app://plugins/com.example.other/1.0.0/main.js", demoFrame)).toBe(true);
        expect(cancelled(`app://${pluginFrameHost(OTHER)}/frame.js`, demoFrame)).toBe(true);
    });

    it("lets a frame load what it is made of", () => {
        expect(cancelled(`app://${pluginFrameHost(DEMO)}/frame.js`, demoFrame)).toBe(false);
        expect(cancelled("app://plugin-api/plugin.js", demoFrame)).toBe(false);
        expect(cancelled("app://plugins/com.example.demo/1.0.0/main.js", demoFrame)).toBe(false);
        expect(cancelled("app://plugins/com.example.other/1.0.0/main.js", otherFrame)).toBe(false);
    });

    it("refuses a frame the network even in a window that is not otherwise cut off", () => {
        expect(cancelled("https://example.com/beacon", demoFrame)).toBe(true);
        // The page of that same window is not this guard's business.
        expect(cancelled("https://example.com/beacon", page)).toBe(false);
    });

    it("never refuses the window's own page its own protocol", () => {
        expect(cancelled("app://windows/workspace/index.js", page)).toBe(false);
        expect(cancelled("app://fs/C:/project/story.json", page)).toBe(false);
        expect(cancelled("app://windows/workspace/index.js", undefined)).toBe(false);
    });

    it("treats a blank child frame as the plugin that made it", () => {
        const blankChild: FakeFrame = { origin: demoFrame.origin, parent: demoFrame };
        const opaqueChild: FakeFrame = { origin: "null", parent: demoFrame };
        expect(cancelled("app://windows/workspace/index.js", blankChild)).toBe(true);
        expect(cancelled("app://windows/workspace/index.js", opaqueChild)).toBe(true);
        expect(cancelled("app://plugin-api/react.js", opaqueChild)).toBe(false);
    });

    it("refuses everything to a frame on a plugin host that names no live plugin", () => {
        const stale: FakeFrame = { origin: `app://${pluginFrameHost("com.example.removed")}`, parent: page };
        expect(cancelled("app://plugin-api/plugin.js", stale)).toBe(true);
    });

    it("leaves other windows, and this one once released, alone", () => {
        expect(cancelled("app://windows/workspace/index.js", demoFrame, 802)).toBe(false);
        devModeNetworkPolicy.releasePluginFrames(WINDOW);
        expect(cancelled("app://windows/workspace/index.js", demoFrame)).toBe(false);
    });

    it("still cuts a confined window's page off from the network", () => {
        devModeNetworkPolicy.confine(WINDOW);
        expect(cancelled("https://example.com/beacon", page)).toBe(true);
        expect(cancelled("app://windows/workspace/index.js", page)).toBe(false);
    });
});
