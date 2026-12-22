import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginApp } from "@/plugin";
import { i18nStore } from "@/lib/i18n";
import { createPluginPrivilegedFacade } from "@/lib/app/privilegedFacade";
import { FocusManager } from "@/lib/workspace/services/ui/FocusManager";
import { KeybindingService } from "@/lib/workspace/services/ui/KeybindingService";
import { PanelService } from "@/lib/workspace/services/ui/PanelService";
import { UIStore } from "@/lib/workspace/services/ui/UIStore";
import { StoryService } from "@/lib/workspace/services/story/StoryService";
import { Services, type WorkspaceContext } from "@/lib/workspace/services/services";
import type { WorkspacePluginDescriptor } from "@shared/types/plugins";
import { createPluginApp } from "../pluginRuntime";
import { createRealmEndpoint, type RealmEndpoint, type RealmPort } from "./endpoint";
import { createPluginRealmHost, type PluginRealmHost } from "./host";
import { PRIVILEGED_SUBSCRIPTIONS } from "./protocol";
import { createRealmPluginApp } from "./realmApp";

/**
 * A plugin in a frame against what really holds its registrations: the app Studio builds for it,
 * over the store the window is drawn from. `realm.test.ts` answers each registration with a cleanup
 * of its own, so it cannot see one registration taking out another that has the same id.
 */
const PLUGIN_ID = "com.example.demo";

const descriptor = {
    plugin: { id: PLUGIN_ID, version: "1.0.0" },
    manifest: {
        manifestVersion: 2,
        id: PLUGIN_ID,
        name: "Demo",
        version: "1.0.0",
        entries: { studio: "main.js" },
        contributes: { blueprintNodes: [], widgets: [], locales: [] },
        permissions: [],
    },
    entryUrl: `app://plugins/${PLUGIN_ID}/main.js`,
} as unknown as WorkspacePluginDescriptor;

const teardown: Array<() => void> = [];

async function connect() {
    const store = new UIStore();
    const keybindings = new KeybindingService(new FocusManager(), store);
    const story = new StoryService();
    vi.spyOn(story, "listStories").mockReturnValue([]);
    const services = new Map<Services, unknown>([
        [Services.UI, {
            panels: new PanelService(store),
            keybindings,
            getStore: () => store,
            editor: { open: vi.fn() },
            notifications: { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() },
        }],
        [Services.Assets, { getAssets: () => ({}) }],
        [Services.ServiceAssets, {}],
        [Services.BlueprintNodeCatalog, {}],
        [Services.Story, story],
        [Services.UIDocument, { getDocument: () => ({ surfaces: [] }) }],
        [Services.LocalBlueprint, { getBlueprintDocument: () => ({ blueprints: {} }) }],
        [Services.Localization, { getKeysIfLoaded: () => undefined }],
        [Services.WorkspaceFreeze, { isFrozen: () => false, getReason: () => null, onChanged: () => () => undefined }],
        [Services.WorkspaceReload, {}],
        [Services.UIEditorState, {}],
    ]);
    const ctx = { services: { get: (service: Services) => services.get(service) } } as unknown as WorkspaceContext;
    const real = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);

    const channel = new MessageChannel();
    const hostEndpoint: RealmEndpoint = createRealmEndpoint(channel.port1 as unknown as RealmPort, { label: "host" });
    const realmEndpoint: RealmEndpoint = createRealmEndpoint(channel.port2 as unknown as RealmPort, { label: "realm" });
    const logs: string[] = [];
    const host: PluginRealmHost = createPluginRealmHost(real.app, hostEndpoint, {
        testProtocolVersion: 1,
        viewUrl: "app://pf-0123456789abcdef0123456789abcdef/view.html",
        log: (level, message) => logs.push(`${level} ${message}`),
    });
    teardown.push(() => {
        host.dispose();
        real.dispose();
        hostEndpoint.close();
        realmEndpoint.close();
    });
    const components: unknown[] = [];
    const { app, settled } = await createRealmPluginApp(realmEndpoint, {
        views: {
            component: component => {
                const known = components.indexOf(component);
                return known >= 0 ? known + 1 : components.push(component);
            },
            icon: () => undefined,
        },
    });
    /** Everything sent so far has been handled, in Studio and back. */
    const idle = async (): Promise<void> => {
        for (let round = 0; round < 3; round += 1) {
            await realmEndpoint.call("log", "info", "idle");
        }
    };
    return { app, settled, idle, store, keybindings, story, logs: () => logs.filter(line => !line.endsWith(" idle")) };
}

const Panel = (): null => null;
const nothing = (): void => undefined;

afterEach(() => {
    for (const run of teardown.splice(0)) {
        run();
    }
    i18nStore.setLocale("en");
    vi.restoreAllMocks();
});

describe("taking a registration back and making it again with the same id", () => {
    // `stop(); stop = register({ id: same, ... })`: how a plugin changes a label or a badge.
    it.each(["once Studio has accepted it", "before Studio has answered"])("leaves the new one, %s", async moment => {
        const { app, settled, idle, store, keybindings, story } = await connect();
        const { ui } = app.services;
        const actionId = `${PLUGIN_ID}.act`;
        const groupId = `${PLUGIN_ID}.menu`;
        const panelId = `${PLUGIN_ID}.panel`;
        const keyId = `${PLUGIN_ID}.key`;
        const storyId = `${PLUGIN_ID}.say`;
        const make = (label: string) => [
            ui.actions.register({ id: actionId, label, onClick: nothing }),
            ui.actions.registerGroup({ id: groupId, label, items: [] }),
            ui.panels.register({ id: panelId, title: label, position: "left", component: Panel } as never),
            ui.keybindings.register({ id: keyId, key: "ctrl+k", description: label, handler: nothing } as never),
            app.services.story.actions.register({ id: storyId, label, createBlock: nothing } as never),
        ];
        const stops = make("Before");
        if (moment.startsWith("once")) {
            await settled();
        }
        for (const stop of stops) {
            void stop();
        }
        const again = make("After");
        await settled();
        await idle();

        expect(store.getActions().map(action => action.label)).toEqual(["After"]);
        expect(store.getActionGroups().map(group => group.label)).toEqual(["After"]);
        expect(store.getPanels().map(panel => panel.title)).toEqual(["After"]);
        expect(keybindings.getAll().filter(binding => binding.id === keyId).map(binding => binding.description)).toEqual(["After"]);
        expect(story.listPluginActions().map(action => action.label)).toEqual(["After"]);

        // And the new ones can be taken back in their turn.
        for (const stop of again) {
            void stop();
        }
        await idle();
        expect(store.getActions()).toEqual([]);
        expect(store.getActionGroups()).toEqual([]);
        expect(store.getPanels()).toEqual([]);
        expect(story.listPluginActions()).toEqual([]);
    });
});

describe("a panel title that follows the editor language", () => {
    const titled = (app: PluginApp, id: string, icon?: string) => {
        const t = app.services.i18n.createTranslator({ messages: { en: { title: "Menu" }, ja: { title: "メニュー" } } });
        return {
            id: `${PLUGIN_ID}.${id}`,
            get title() {
                return t.t("title");
            },
            icon,
            position: "left",
            component: Panel,
        } as never;
    };

    it("changes with it, and the panel stays where the author put it", async () => {
        const { app, settled, store } = await connect();
        const stop = app.services.ui.panels.register(titled(app, "one"));
        app.services.ui.panels.registerMany([titled(app, "two")]);
        await settled();
        expect(store.getPanels().map(panel => panel.title)).toEqual(["Menu", "Menu"]);
        store.setPanelVisibility(`${PLUGIN_ID}.one`, false);

        i18nStore.setLocale("ja");
        await vi.waitFor(() => expect(store.getPanels().map(panel => panel.title)).toEqual(["メニュー", "メニュー"]));
        await settled();
        expect(store.getPanels().map(panel => panel.id)).toEqual([`${PLUGIN_ID}.one`, `${PLUGIN_ID}.two`]);
        // Hidden by the author, and still hidden: the panel was given a title, not registered afresh.
        expect(store.getPanelVisibility()[`${PLUGIN_ID}.one`]).toBe(false);

        void stop();
        await vi.waitFor(() => expect(store.getPanels().map(panel => panel.id)).toEqual([`${PLUGIN_ID}.two`]));
        // A panel taken back is not brought back by a language change.
        i18nStore.setLocale("en");
        await vi.waitFor(() => expect(store.getPanels().map(panel => panel.title)).toEqual(["Menu"]));
    });

    it("costs a panel whose title does not change nothing", async () => {
        const { app, settled, idle, store } = await connect();
        app.services.ui.panels.register({ id: `${PLUGIN_ID}.plain`, title: "Plain", position: "left", component: Panel } as never);
        await settled();
        const [before] = store.getPanels();
        i18nStore.setLocale("ja");
        await vi.waitFor(() => expect(app.services.i18n.locale).toBe("ja"));
        await idle();
        expect(store.getPanels()[0]).toBe(before);
    });
});

describe("a registration refused after the plugin has loaded", () => {
    it("is written to Studio's log with what was refused", async () => {
        const { app, settled, idle, logs } = await connect();
        await settled();
        app.services.ui.actions.register({ id: "someone.else.act", label: "Act", onClick: nothing });
        app.services.ui.panels.registerMany([
            { id: `${PLUGIN_ID}.fine`, title: "Fine", position: "left", component: Panel },
            { id: "someone.else.panel", title: "Panel", position: "left", component: Panel },
        ] as never);
        app.services.blueprintNodes.register({ type: "undeclared.node", pins: [], execute: nothing } as never);
        await idle();
        expect(logs()).toHaveLength(3);
        expect(logs()[0]).toMatch(/^error \[plugin:com\.example\.demo\] app\.services\.ui\.actions\.register\("someone\.else\.act"\) was refused: .+/);
        expect(logs()[1]).toContain(`app.services.ui.panels.registerMany("${PLUGIN_ID}.fine", "someone.else.panel") was refused: `);
        expect(logs()[2]).toContain('app.services.blueprintNodes.register("undeclared.node") was refused: ');
    });

    it("is the loader's to report while the plugin is still loading", async () => {
        const { app, settled, idle, logs } = await connect();
        app.services.ui.actions.register({ id: "someone.else.act", label: "Act", onClick: nothing });
        await idle();
        await expect(settled()).rejects.toThrow(/someone\.else\.act/);
        expect(logs()).toEqual([]);
    });
});

describe("the subscriptions among the privileged members", () => {
    it("are exactly the facade's: each listed one exists, and none is missing", () => {
        const facade = createPluginPrivilegedFacade(descriptor.plugin).app;
        const found: string[] = [];
        const visit = (node: object, prefix: string): void => {
            for (const [key, value] of Object.entries(node)) {
                const at = prefix ? `${prefix}.${key}` : key;
                if (typeof value === "function") {
                    if (/^on[A-Z]/.test(key)) {
                        found.push(at);
                    }
                } else if (typeof value === "object" && value !== null) {
                    visit(value as object, at);
                }
            }
        };
        visit(facade, "");
        expect([...PRIVILEGED_SUBSCRIPTIONS].sort()).toEqual(found.sort());
    });
});
