import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginApp } from "narraleaf-studio/plugin";
import { SidechatReferenceStore } from "./references";
import { SidechatSession } from "./session";

const require = createRequire(import.meta.url);
const { JSDOM } = require("jsdom") as {
    JSDOM: new (html: string, options?: { url?: string; pretendToBeVisual?: boolean }) => {
        window: Window & typeof globalThis & { close(): void };
    };
};

vi.mock("narraleaf-studio/plugin", () => {
    const Null = () => null;
    return {
        ui: {
            Panel: { Root: Null, EmptyState: Null },
            Button: Null,
            IconButton: Null,
            Select: Null,
            TextArea: Null,
            ConfirmModal: Null,
        },
    };
});

function makeApp() {
    const readJson = vi.fn(async () => null);
    const read = vi.fn(async () => ({ success: true as const, data: { found: false as const } }));
    const state = vi.fn(async () => ({ success: true as const, data: { fullAccess: false } }));
    const list = vi.fn(async () => ({ success: true as const, data: { secrets: [] } }));
    const cancel = vi.fn(async () => ({ success: true as const, data: { cancelled: 0 } }));
    const app = {
        services: {
            i18n: {
                locale: "en",
                createTranslator: () => ({ locale: "en", t: (key: string) => key }),
                onLocaleChange: vi.fn(() => () => undefined),
            },
            storage: { readJson },
            workspace: { frozen: false },
        },
        privileged: {
            agent: {
                tools: { state, cancel },
                secrets: { list },
            },
            storage: { read },
        },
    } as unknown as PluginApp;
    return { app, readJson, read, state, list };
}

let closeDom: (() => void) | null = null;

function installDom() {
    const dom = new JSDOM("<!doctype html><html><body></body></html>", {
        url: "http://localhost/",
        pretendToBeVisual: true,
    });
    const window = dom.window;
    vi.stubGlobal("window", window);
    vi.stubGlobal("document", window.document);
    vi.stubGlobal("navigator", window.navigator);
    vi.stubGlobal("HTMLElement", window.HTMLElement);
    vi.stubGlobal("Node", window.Node);
    vi.stubGlobal("Element", window.Element);
    vi.stubGlobal("SVGElement", window.SVGElement);
    vi.stubGlobal("MutationObserver", window.MutationObserver);
    vi.stubGlobal("getComputedStyle", window.getComputedStyle.bind(window));
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    closeDom = () => window.close();
}

afterEach(() => {
    closeDom?.();
    closeDom = null;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("sidechat panel loading", () => {
    it("loads stored state on first mount and reuses it when the panel remounts", async () => {
        installDom();
        const { render, waitFor } = await import("@testing-library/react/pure");
        const { SidechatPanel } = await import("./SidechatPanel");
        const { app, readJson, read, state, list } = makeApp();
        const session = new SidechatSession(app);
        const load = vi.spyOn(session, "load");
        const references = new SidechatReferenceStore();

        expect(readJson).not.toHaveBeenCalled();

        const first = render(<SidechatPanel app={app} session={session} references={references} />);
        expect(load).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(session.getSnapshot().ready).toBe(true));
        const storedReads = read.mock.calls.length;
        first.unmount();

        const second = render(<SidechatPanel app={app} session={session} references={references} />);
        await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
        await Promise.resolve();
        second.unmount();

        expect(readJson).toHaveBeenCalledTimes(1);
        expect(state).toHaveBeenCalledTimes(1);
        expect(list).toHaveBeenCalledTimes(1);
        expect(read).toHaveBeenCalledTimes(storedReads);
    });
});
