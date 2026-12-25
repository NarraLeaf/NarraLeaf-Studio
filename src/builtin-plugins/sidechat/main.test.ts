import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginApp, PluginReference } from "narraleaf-studio/plugin";

vi.mock("narraleaf-studio/plugin", () => ({
    definePlugin: <T,>(definition: T) => definition,
    PanelPosition: { Right: "right" },
}));
vi.mock("./SidechatPanel", () => ({ SidechatPanel: () => null }));

import SidechatPlugin from "./main";
import { SidechatReferenceStore } from "./references";
import { SidechatSession } from "./session";

type RegisteredPanel = {
    id: string;
    defaultVisible?: boolean;
    component: () => { props: { session: SidechatSession; references: SidechatReferenceStore } };
};

function makeApp() {
    const registered: RegisteredPanel[] = [];
    const quoteListeners = new Set<(reference: PluginReference) => void>();
    const activeListeners = new Set<(reference: PluginReference | null) => void>();
    const show = vi.fn();
    const readJson = vi.fn(async () => null);
    const read = vi.fn(async () => ({ success: true as const, data: { found: false as const } }));
    const state = vi.fn(async () => ({ success: true as const, data: { fullAccess: false } }));
    const list = vi.fn(async () => ({ success: true as const, data: { secrets: [] } }));
    const cancel = vi.fn(async () => ({ success: true as const, data: { cancelled: 0 } }));
    const register = vi.fn((panel: RegisteredPanel) => {
        registered.push(panel);
        return vi.fn();
    });
    const app = {
        services: {
            i18n: {
                createTranslator: () => ({ locale: "en", t: (key: string) => key }),
            },
            ui: { panels: { register, show } },
            storage: { readJson, writeJson: vi.fn(async () => undefined) },
            workspace: { frozen: false },
            references: {
                list: vi.fn(async () => []),
                active: vi.fn(() => null),
                onActiveChange: vi.fn((listener: (reference: PluginReference | null) => void) => {
                    activeListeners.add(listener);
                    return () => activeListeners.delete(listener);
                }),
                onQuote: vi.fn((listener: (reference: PluginReference) => void) => {
                    quoteListeners.add(listener);
                    return () => quoteListeners.delete(listener);
                }),
            },
        },
        privileged: {
            agent: {
                tools: { state, cancel },
                secrets: { list },
            },
            storage: { read },
        },
    } as unknown as PluginApp;
    return { app, registered, quoteListeners, activeListeners, show, readJson, read, state, list };
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("sidechat plugin setup", () => {
    it("keeps stored state untouched until the panel is opened", async () => {
        const load = vi.spyOn(SidechatSession.prototype, "load");
        const { app, registered, readJson, read, state, list } = makeApp();

        const cleanup = await SidechatPlugin.setup(app);

        expect(registered).toHaveLength(1);
        expect(registered[0]?.defaultVisible).toBe(false);
        expect(load).not.toHaveBeenCalled();
        expect(readJson).not.toHaveBeenCalled();
        expect(read).not.toHaveBeenCalled();
        expect(state).not.toHaveBeenCalled();
        expect(list).not.toHaveBeenCalled();

        await cleanup?.();
    });

    it("keeps active references and opens the panel when a quote arrives", async () => {
        const { app, registered, quoteListeners, activeListeners, show } = makeApp();
        const cleanup = await SidechatPlugin.setup(app);
        const panel = registered[0]!.component();
        const scene: PluginReference = {
            kind: "scene",
            name: "Corridor",
            path: "story:starfall/scene:corridor",
            storyId: "starfall",
            sceneId: "corridor",
        };
        const line: PluginReference = {
            kind: "line",
            name: "12 Corridor:67",
            path: "story:starfall/scene:corridor/line:12",
            storyId: "starfall",
            sceneId: "corridor",
            blockId: "block-12",
            lineNumber: 12,
            text: "The last bell rang twenty minutes ago.",
        };

        for (const listener of activeListeners) {
            listener(scene);
        }
        expect(panel.props.references.getSnapshot().visible).toEqual([scene]);

        for (const listener of quoteListeners) {
            listener(line);
        }
        expect(show).toHaveBeenCalledWith("narraleaf.sidechat.panel");
        expect(panel.props.references.getSnapshot().manual).toEqual([line]);
        expect(panel.props.references.getSnapshot().visible).toEqual([scene, line]);

        await cleanup?.();
    });
});
