import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginApp, PluginReference, PluginReferenceCandidate } from "@/plugin";
import { createRealmEndpoint, type RealmEndpoint, type RealmPort } from "./endpoint";
import { createPluginRealmHost, type PluginRealmHost } from "./host";
import { workspaceTabs } from "./hostTabs";
import { REALM_NOTIFICATIONS_AT_ONCE, REALM_NOTIFICATION_EVERY_MS } from "./pace";
import { REALM_REFUSALS, REALM_VIEW_FAILED, REALM_CLIPBOARD_WRITE } from "./protocol";
import { createRealmPluginApp, type RealmViewRegistry } from "./realmApp";
import { UIStore } from "@/lib/workspace/services/ui/UIStore";

/**
 * A stand-in for the `app` Studio builds for a plugin in its own page. Each registration answers
 * with a spy cleanup and remembers what it was given, so a test can call it the way Studio would.
 */
const initialReference: PluginReference = {
    kind: "scene",
    name: "Corridor",
    path: "story:st1/scene:sc1",
    storyId: "st1",
    storyName: "Main",
    sceneId: "sc1",
    sceneName: "Corridor",
};

const referenceCandidates: PluginReferenceCandidate[] = [
    {
        key: "story:st1",
        kind: "story",
        name: "Main",
        path: "story:st1",
        storyId: "st1",
        storyName: "Main",
    },
    {
        key: "scene:st1:sc1",
        ...initialReference,
    },
];

function fakeHostApp() {
    const cleanups: Array<ReturnType<typeof vi.fn>> = [];
    const taken: Record<string, unknown[]> = {};
    const take = (name: string) => (value: unknown) => {
        (taken[name] ??= []).push(value);
        const cleanup = vi.fn();
        cleanups.push(cleanup);
        return cleanup;
    };
    let frozen = false;
    let locale = "en";
    const freezeListeners = new Set<(frozen: boolean, reason: string | null) => void>();
    const localeListeners = new Set<(locale: string) => void>();
    let activeReference: PluginReference | null = initialReference;
    const activeReferenceListeners = new Set<(reference: PluginReference | null) => void>();
    const quoteListeners = new Set<(reference: PluginReference) => void>();
    const listReferences = vi.fn(async () => referenceCandidates);
    const assets = { image: { a1: { id: "a1", type: "image", name: "bg.png" } } };
    const fetched: unknown[] = [];
    const frameSubscription = { cancel: vi.fn() };
    const frameHandlers: Array<(frame: unknown) => void> = [];
    const contextSet = vi.fn();
    const notifications = { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() };
    let panelVisibility: Record<string, boolean> = {};
    const panelListeners = new Set<() => void>();
    const announcePanels = () => {
        for (const listener of panelListeners) {
            listener();
        }
    };
    const showPanel = vi.fn((panelId: string) => {
        panelVisibility = { ...panelVisibility, [panelId]: true };
        announcePanels();
    });
    const hidePanel = vi.fn((panelId: string) => {
        panelVisibility = { ...panelVisibility, [panelId]: false };
        announcePanels();
    });
    const togglePanel = vi.fn((panelId: string) => {
        panelVisibility = { ...panelVisibility, [panelId]: !panelVisibility[panelId] };
        announcePanels();
    });
    const stat = vi.fn(async (path: string) => ({ path, size: 3 }));
    const registeredNodes: unknown[] = [];
    let selectProvider: (() => unknown[]) | undefined;
    const notifySelectChanged = vi.fn();
    const editorOpen = vi.fn();
    const editorClose = vi.fn();

    const app = {
        plugin: { id: "com.example.demo", version: "1.0.0" },
        manifest: { id: "com.example.demo", name: "Demo" },
        privileged: {
            fs: { stat },
            agent: {
                network: {
                    onFrame: (handler: (frame: unknown) => void) => {
                        frameHandlers.push(handler);
                        return frameSubscription;
                    },
                },
                tools: { onAwaitingApproval: () => ({ cancel: vi.fn() }) },
            },
        },
        services: {
            storage: {
                readJson: vi.fn(async (namespace: string) => ({ namespace })),
                writeJson: vi.fn(async () => undefined),
            },
            assets: {
                getMap: () => assets,
                get: (type: string, id: string) => (assets as Record<string, Record<string, unknown>>)[type]?.[id],
                fetch: vi.fn(async (asset: unknown) => {
                    fetched.push(asset);
                    return { data: new Uint8Array([1, 2, 3]), metadata: {} };
                }),
            },
            workspace: {
                get frozen() {
                    return frozen;
                },
                get freezeReason() {
                    return frozen ? "manual" : null;
                },
                onFreezeChange: (listener: (frozen: boolean, reason: string | null) => void) => {
                    freezeListeners.add(listener);
                    return () => void freezeListeners.delete(listener);
                },
                registerReloader: take("reloader"),
            },
            i18n: {
                get locale() {
                    return locale;
                },
                onLocaleChange: (listener: (locale: string) => void) => {
                    localeListeners.add(listener);
                    return () => void localeListeners.delete(listener);
                },
            },
            agent: { registerTool: take("tool"), registerTools: take("tools") },
            tests: { register: take("test"), registerMany: take("tests") },
            textEditor: {
                registerLanguage: take("language"),
                registerAction: take("textAction"),
                registerPreview: take("preview"),
            },
            ui: {
                panels: {
                    register: take("panel"),
                    registerMany: take("panels"),
                    show: showPanel,
                    hide: hidePanel,
                    toggle: togglePanel,
                    isVisible: (panelId: string) => panelVisibility[panelId] ?? false,
                },
                actions: { register: take("action"), registerMany: take("actions"), registerGroup: take("group") },
                keybindings: { register: take("keybinding"), registerMany: take("keybindings") },
                notifications,
                context: { set: contextSet },
                editors: { open: editorOpen, close: editorClose },
            },
            widgets: { list: () => [{ type: "core.button" }] },
            inlineTextEffects: { register: take("effect"), registerMany: take("effects") },
            interface: { listSurfaces: () => [{ id: "s1", name: "Title" }], listGlobalFns: () => [] },
            localization: { listKeys: () => [], registerWords: take("words") },
            references: {
                list: listReferences,
                active: () => activeReference,
                onActiveChange: (listener: (reference: PluginReference | null) => void) => {
                    activeReferenceListeners.add(listener);
                    return () => void activeReferenceListeners.delete(listener);
                },
                onQuote: (listener: (reference: PluginReference) => void) => {
                    quoteListeners.add(listener);
                    return () => void quoteListeners.delete(listener);
                },
            },
            story: {
                listStories: () => [{ id: "st1", name: "Main" }],
                listScenes: vi.fn(async () => [{ id: "sc1" }]),
                actions: { register: take("storyAction") },
            },
            voice: { listUnits: vi.fn(async () => []) },
            blueprintNodes: {
                register: (def: unknown) => {
                    if ((def as { type?: string }).type === "undeclared") {
                        throw new Error("Node type is not declared in the manifest: undeclared");
                    }
                    registeredNodes.push(def);
                },
                registerMany: (defs: unknown[]) => void registeredNodes.push(...defs),
                registerDynamicSelectOptionsSource: (_id: string, provider: () => unknown[]) => {
                    selectProvider = provider;
                    const cleanup = vi.fn();
                    cleanups.push(cleanup);
                    return cleanup;
                },
                notifyDynamicSelectOptionsChanged: notifySelectChanged,
            },
        },
    };

    return {
        app: app as unknown as PluginApp,
        contextSet,
        fetched,
        taken,
        cleanups,
        notifications,
        listReferences,
        stat,
        frameHandlers,
        frameSubscription,
        registeredNodes,
        notifySelectChanged,
        editorOpen,
        editorClose,
        showPanel,
        hidePanel,
        togglePanel,
        panelVisibility: () => panelVisibility,
        onPanelsChange: (listener: () => void) => {
            panelListeners.add(listener);
            return () => void panelListeners.delete(listener);
        },
        selectOptions: () => selectProvider?.(),
        setFrozen: (next: boolean) => {
            frozen = next;
            for (const listener of freezeListeners) {
                listener(frozen, frozen ? "manual" : null);
            }
        },
        setLocale: (next: string) => {
            locale = next;
            for (const listener of localeListeners) {
                listener(locale);
            }
        },
        setActiveReference: (next: PluginReference | null) => {
            activeReference = next;
            for (const listener of [...activeReferenceListeners]) {
                listener(next);
            }
        },
        quoteReference: (reference: PluginReference) => {
            for (const listener of [...quoteListeners]) {
                listener(reference);
            }
        },
        followers: () => freezeListeners.size + localeListeners.size + activeReferenceListeners.size,
        quoteFollowers: () => quoteListeners.size,
    };
}

const open: RealmEndpoint[] = [];
const hosts: PluginRealmHost[] = [];

/**
 * A stand-in for what keeps a plugin's components and draws its icons in a real frame
 * (`frame/views.tsx`, tested on its own): a number per component, and an icon "drawn" as markup
 * that says what it was given.
 */
function stubViews() {
    const components: unknown[] = [];
    const registry: RealmViewRegistry = {
        component: component => {
            const known = components.indexOf(component);
            return known >= 0 ? known + 1 : components.push(component);
        },
        icon: node => (typeof node === "string" ? { svg: node.startsWith("<") ? node : `<svg data-icon="${node}"></svg>` } : undefined),
    };
    return { components, registry };
}

/**
 * @param options.store Studio's real store of tabs, wired the way the workspace wires it
 *   (`pluginRuntime.ts`): the plugin's app opens and closes in a group, and the host is handed
 *   the tabs of every group.
 */
async function connect(options: { store?: UIStore } = {}) {
    const fake = fakeHostApp();
    const store = options.store;
    if (store) {
        fake.editorOpen.mockImplementation((tab: never, groupId?: string) => store.openEditorTabInGroup(tab, groupId));
        fake.editorClose.mockImplementation((tabId: string, groupId?: string) => void store.closeEditorTabInGroup(tabId, groupId));
    }
    const channel = new MessageChannel();
    const hostErrors: string[] = [];
    const hostEndpoint = createRealmEndpoint(channel.port1 as unknown as RealmPort, {
        label: "host",
        onError: (what, error) => hostErrors.push(`${what}: ${error.message}`),
    });
    const realmEndpoint = createRealmEndpoint(channel.port2 as unknown as RealmPort, { label: "realm" });
    open.push(hostEndpoint, realmEndpoint);
    const logs: string[] = [];
    const written: string[] = [];
    const host = createPluginRealmHost(fake.app, hostEndpoint, {
        testProtocolVersion: 7,
        viewUrl: "app://pf-0123456789abcdef0123456789abcdef/view.html",
        log: (level, message) => logs.push(`${level} ${message}`),
        writeClipboard: async text => void written.push(text),
        panels: {
            getVisibility: () => fake.panelVisibility(),
            onChange: listener => fake.onPanelsChange(listener),
        },
        ...(store ? { tabs: workspaceTabs(store) } : {}),
    });
    hosts.push(host);
    const views = stubViews();
    const kitWords: Array<Record<string, string>> = [];
    const { app, init, settled } = await createRealmPluginApp(realmEndpoint, {
        views: views.registry,
        onKitWords: words => kitWords.push(words),
    });
    return { fake, host, hostEndpoint, realmEndpoint, app, init, settled, logs, hostErrors, views, kitWords, written };
}

afterEach(() => {
    for (const host of hosts.splice(0)) {
        host.dispose();
    }
    for (const endpoint of open.splice(0)) {
        endpoint.close();
    }
    vi.restoreAllMocks();
});

describe("a plugin app across a realm boundary", () => {
    it("answers synchronous reads from the mirror", async () => {
        const { app } = await connect();
        expect(app.plugin.id).toBe("com.example.demo");
        expect(app.services.assets.getMap()).toEqual({ image: { a1: { id: "a1", type: "image", name: "bg.png" } } });
        expect(app.services.assets.get("image" as never, "a1")).toEqual({ id: "a1", type: "image", name: "bg.png" });
        expect(app.services.assets.list("audio" as never)).toEqual([]);
        expect(app.services.story.listStories()).toEqual([{ id: "st1", name: "Main" }]);
        expect(app.services.interface.listSurfaces()).toEqual([{ id: "s1", name: "Title" }]);
        expect(app.services.widgets.has("core.button")).toBe(true);
        expect(app.services.workspace.frozen).toBe(false);
        expect(app.services.i18n.locale).toBe("en");
        expect(app.services.references.active()).toEqual(initialReference);
        expect(app.services.tests.protocolVersion).toBe(7);
    });

    it("shows, hides and reads panel visibility through the mirror", async () => {
        const { app, fake } = await connect();
        const panelId = "com.example.demo.panel";

        expect(app.services.ui.panels.isVisible(panelId)).toBe(false);
        app.services.ui.panels.show(panelId);
        await vi.waitFor(() => expect(fake.showPanel).toHaveBeenCalledWith(panelId));
        await vi.waitFor(() => expect(app.services.ui.panels.isVisible(panelId)).toBe(true));

        app.services.ui.panels.toggle(panelId);
        await vi.waitFor(() => expect(fake.togglePanel).toHaveBeenCalledWith(panelId));
        await vi.waitFor(() => expect(app.services.ui.panels.isVisible(panelId)).toBe(false));

        app.services.ui.panels.hide(panelId);
        await vi.waitFor(() => expect(fake.hidePanel).toHaveBeenCalledWith(panelId));
        expect(app.services.ui.panels.isVisible(panelId)).toBe(false);
    });

    it("follows the freeze state and the editor language", async () => {
        const { app, fake } = await connect();
        const onFreeze = vi.fn();
        const onLocale = vi.fn();
        app.services.workspace.onFreezeChange(onFreeze);
        app.services.i18n.onLocaleChange(onLocale);
        const t = app.services.i18n.createTranslator({
            fallbackLocale: "en",
            messages: { en: { hi: "Hello {name}" }, "zh-CN": { hi: "你好 {name}" } },
        });
        expect(t.t("hi", { name: "A" })).toBe("Hello A");

        fake.setFrozen(true);
        await vi.waitFor(() => expect(onFreeze).toHaveBeenCalledWith(true, "manual"));
        expect(app.services.workspace.frozen).toBe(true);

        fake.setLocale("zh-CN");
        await vi.waitFor(() => expect(onLocale).toHaveBeenCalledWith("zh-CN"));
        expect(t.t("hi", { name: "A" })).toBe("你好 A");
        expect(t.t("missing")).toBe("missing");
    });

    it("lists references, follows the active one, and hears quotes", async () => {
        const { app, fake, settled } = await connect();
        expect(await app.services.references.list()).toEqual(referenceCandidates);
        expect(fake.listReferences).toHaveBeenCalledTimes(1);

        const seenActive: Array<PluginReference | null> = [];
        const stopActive = app.services.references.onActiveChange(reference => seenActive.push(reference));
        const line: PluginReference = {
            kind: "line",
            name: "12 Corridor:67",
            path: "story:st1/scene:sc1/line:12",
            storyId: "st1",
            sceneId: "sc1",
            blockId: "block-12",
            lineNumber: 12,
            text: "The last bell rang.",
        };
        fake.setActiveReference(line);
        await vi.waitFor(() => expect(seenActive).toEqual([line]));
        expect(app.services.references.active()).toEqual(line);

        stopActive();
        fake.setActiveReference(null);
        await vi.waitFor(() => expect(app.services.references.active()).toBeNull());
        expect(seenActive).toEqual([line]);

        const quoted: PluginReference[] = [];
        const stopQuote = app.services.references.onQuote(reference => quoted.push(reference));
        await settled();
        fake.quoteReference(line);
        await vi.waitFor(() => expect(quoted).toEqual([line]));
        expect(fake.quoteFollowers()).toBe(1);

        stopQuote();
        await vi.waitFor(() => expect(fake.quoteFollowers()).toBe(0));
        fake.quoteReference(line);
        await app.services.storage.readJson("after-quote");
        expect(quoted).toEqual([line]);
    });

    it("sends only what changed when asked to refresh", async () => {
        const { app, host, hostEndpoint, fake } = await connect();
        const send = vi.spyOn(hostEndpoint, "send");
        host.refresh();
        expect(send).not.toHaveBeenCalled();

        (fake.app.services.story as { listStories: () => unknown }).listStories = () => [{ id: "st2", name: "Side" }];
        host.refresh();
        expect(send).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledWith("mirror.update", { stories: [{ id: "st2", name: "Side" }] });
        await vi.waitFor(() => expect(app.services.story.listStories()).toEqual([{ id: "st2", name: "Side" }]));
    });

    it("brings the mirror up to date before the plugin hears anything from Studio", async () => {
        const { app, fake, settled } = await connect();
        const seenOnClick: unknown[] = [];
        app.services.ui.actions.register({
            id: "com.example.demo.read",
            onClick: () => void seenOnClick.push(app.services.story.listStories()),
        } as never);
        await settled();

        // Nobody told the realm; the change is picked up on the way to the callback.
        (fake.app.services.story as { listStories: () => unknown }).listStories = () => [{ id: "st9", name: "New" }];
        (fake.taken.action[0] as { onClick: (w: unknown) => void }).onClick({});
        await vi.waitFor(() => expect(seenOnClick).toEqual([[{ id: "st9", name: "New" }]]));

        // And on the way to an answer.
        (fake.app.services.story as { listStories: () => unknown }).listStories = () => [];
        await app.services.storage.readJson("settings");
        expect(app.services.story.listStories()).toEqual([]);
    });

    it("sends the asset catalogue only after being told it changed", async () => {
        const { app, fake, host } = await connect();
        (fake.app.services.assets as { getMap: () => unknown }).getMap = () => ({ image: {} });
        host.refresh();
        await app.services.storage.readJson("settings");
        expect(app.services.assets.getMap()).toEqual({ image: { a1: { id: "a1", type: "image", name: "bg.png" } } });

        host.assetsChanged();
        host.refresh();
        await vi.waitFor(() => expect(app.services.assets.getMap()).toEqual({ image: {} }));
    });

    it("sends the asset catalogue once for a run of changes, without waiting for the plugin to be told anything", async () => {
        const { app, fake, host, hostEndpoint } = await connect();
        const sends = vi.spyOn(hostEndpoint, "send");
        const read = vi.spyOn(fake.app.services.assets, "getMap");
        const map = fake.app.services.assets.getMap() as unknown as Record<string, Record<string, unknown>>;
        read.mockClear();
        for (let index = 0; index < 1000; index += 1) {
            map.image[`b${index}`] = { id: `b${index}`, type: "image", name: "x" };
            host.assetsChanged();
        }
        await vi.waitFor(() => expect(app.services.assets.get("image" as never, "b999")).toBeDefined());
        expect(sends.mock.calls.filter(([method]) => method === "mirror.update")).toHaveLength(1);
        expect(read.mock.calls.length).toBeLessThan(5);
    });

    it("reads the asset catalogue afresh for a plugin whose reloader runs", async () => {
        const { app, fake, settled } = await connect();
        let seen: unknown;
        app.services.workspace.registerReloader(() => {
            seen = app.services.assets.get("image" as never, "restored");
        });
        await settled();
        (fake.app.services.assets.getMap() as unknown as Record<string, Record<string, unknown>>).image.restored = { id: "restored", type: "image" };
        await (fake.taken.reloader[0] as () => Promise<void>)();
        expect(seen).toEqual({ id: "restored", type: "image" });
    });

    it("does not read everything again for each of the calls a plugin makes in a burst", async () => {
        const { fake, realmEndpoint, app } = await connect();
        const read = vi.spyOn(fake.app.services.story, "listStories");
        for (let index = 0; index < 200; index += 1) {
            await realmEndpoint.call("dispose", 0);
        }
        expect(read.mock.calls.length).toBeLessThan(60);
        // And what changed meanwhile still arrives.
        read.mockReturnValue([{ id: "st2", name: "Side" }]);
        await realmEndpoint.call("dispose", 0);
        await vi.waitFor(() => expect(app.services.story.listStories()).toEqual([{ id: "st2", name: "Side" }]));
    });

    it("hands the app over once", async () => {
        const { realmEndpoint } = await connect();
        await expect(realmEndpoint.call("init")).rejects.toThrow(/already been handed/);
    });

    it("keeps no more registrations standing than one plugin could need, and undoes the one too many", async () => {
        const { app, fake, settled, realmEndpoint } = await connect();
        for (let index = 0; index < 10_000; index += 1) {
            void realmEndpoint.call("textEditor.registerLanguage", { id: "com.example.demo.l", extensions: ["x"] });
        }
        await settled();
        await expect(realmEndpoint.call("textEditor.registerLanguage", { id: "com.example.demo.l", extensions: ["x"] })).rejects.toThrow(/more registrations/);
        expect(fake.cleanups).toHaveLength(10_001);
        expect(fake.cleanups[10_000]).toHaveBeenCalledTimes(1);
        expect(app.plugin.id).toBe("com.example.demo");
    }, 60_000);

    it("looks an asset up among the project's, whatever its type and id are spelt like", async () => {
        const { app, fake } = await connect();
        for (const [type, id] of [["constructor", "prototype"], ["__proto__", "toString"], ["image", "constructor"]]) {
            await expect(app.services.assets.fetch({ type, id } as never)).rejects.toThrow(/No such asset/);
        }
        expect(fake.fetched).toEqual([]);
    });

    it("hands the frame the enums its copy of the plugin module exports", async () => {
        const { init } = await connect();
        expect(init.constants.PanelPosition).toEqual({ Left: "left", Right: "right", Bottom: "bottom" });
        expect(init.constants.AssetSource).toEqual({ Local: "local", Remote: "remote" });
        expect(init.constants.AssetType.Image).toBe("image");
    });

    it("registers an action without handing the plugin the workspace", async () => {
        const { app, fake, settled } = await connect();
        const seen: unknown[] = [];
        const dispose = app.services.ui.actions.register({
            id: "com.example.demo.run",
            label: "Run",
            icon: { $$typeof: Symbol.for("react.transitional.element") } as never,
            when: "focus.area == 'editor' && demo.ready",
            onClick: workspace => void seen.push(workspace),
        });
        await settled();
        const registered = fake.taken.action[0] as { id: string; label: string; icon?: unknown; when?: unknown; onClick: (w: unknown) => void };
        expect(registered.id).toBe("com.example.demo.run");
        expect(registered.label).toBe("Run");
        // As the text it was written as: Studio's side reads and evaluates it.
        expect(registered.when).toBe("focus.area == 'editor' && demo.ready");

        const liveWorkspace = { getContext: () => ({ services: "LIVE" }) };
        registered.onClick(liveWorkspace);
        await vi.waitFor(() => expect(seen).toHaveLength(1));
        expect(seen[0]).not.toBe(liveWorkspace);
        expect(() => (seen[0] as { getContext(): unknown }).getContext()).toThrow(/runs in a frame of its own/);

        expect(fake.cleanups[0]).not.toHaveBeenCalled();
        void dispose();
        await vi.waitFor(() => expect(fake.cleanups[0]).toHaveBeenCalledTimes(1));
    });

    it("carries `when` as an expression on every row of a menu and on a keybinding", async () => {
        const { app, fake, settled } = await connect();
        const onClick = (): void => undefined;
        app.services.ui.actions.registerGroup({
            id: "com.example.demo.menu",
            label: "Demo",
            actions: [{ id: "com.example.demo.a", label: "A", onClick, when: "demo.a" }, { separator: true }],
            items: [{ id: "com.example.demo.more", label: "More", items: [{ id: "com.example.demo.b", label: "B", onClick, when: "!demo.a" }] }],
        });
        app.services.ui.keybindings.register({ id: "com.example.demo.key", key: "ctrl+k", handler: () => undefined, when: "focus.area != 'dialog'" });
        await settled();
        const group = fake.taken.group[0] as { actions: Array<{ when?: unknown }>; items: Array<{ items: Array<{ when?: unknown }> }> };
        expect(group.actions[0]!.when).toBe("demo.a");
        expect(group.items[0]!.items[0]!.when).toBe("!demo.a");
        expect((fake.taken.keybinding[0] as { when?: unknown }).when).toBe("focus.area != 'dialog'");
    });

    it("throws, where it was written, a `when` that is a function or is not an expression", async () => {
        const { app, fake, settled } = await connect();
        const onClick = (): void => undefined;
        // Not offered always instead: that would show it exactly where its author said not to.
        expect(() => app.services.ui.actions.register({ id: "com.example.demo.fn", label: "Fn", onClick, when: () => true }))
            .toThrow(/An action's `when` is an expression in a plugin that runs in a frame of its own/);
        expect(() => app.services.ui.keybindings.register({ id: "com.example.demo.k", key: "ctrl+k", handler: onClick, when: () => true }))
            .toThrow(/A keybinding's `when` is an expression/);
        expect(() => app.services.ui.actions.register({ id: "com.example.demo.bad", label: "Bad", onClick, when: "demo.a = 1" }))
            .toThrow(/`=` is written `==` at character 8/);
        expect(() => app.services.ui.actions.registerGroup({
            id: "com.example.demo.menu",
            label: "Demo",
            items: [{ id: "com.example.demo.more", label: "More", items: [{ id: "com.example.demo.b", label: "B", onClick, when: "(" }] }],
        })).toThrow(/stops short/);
        await settled();
        expect(fake.taken.action ?? []).toEqual([]);
        expect(fake.taken.group ?? []).toEqual([]);
        expect(fake.taken.keybinding ?? []).toEqual([]);
    });

    it("refuses, on Studio's side too, a `when` that did not arrive as text", async () => {
        const { realmEndpoint, fake } = await connect();
        await expect(realmEndpoint.call("ui.actions.register", { id: "com.example.demo.x", label: "X", onClick: () => undefined, when: 1 }))
            .rejects.toThrow(/An action's `when` is an expression/);
        await expect(realmEndpoint.call("ui.keybindings.register", { id: "com.example.demo.k", key: "ctrl+k", handler: () => undefined, when: {} }))
            .rejects.toThrow(/A keybinding's `when` is an expression/);
        expect(fake.taken.action ?? []).toEqual([]);
    });

    describe("a definition as Studio's registries receive it", () => {
        const onClick = (): void => undefined;

        it("refuses a field of the wrong type, naming it, before anything is registered", async () => {
            const { realmEndpoint, fake } = await connect();
            const action = { id: "com.example.demo.a", label: "A", onClick };
            const refused: Array<[method: string, ...argsThenExpected: unknown[]]> = [
                // A key that is not text would be read by every keypress after it.
                ["ui.keybindings.register", { id: "com.example.demo.k", key: 42, handler: onClick }, /A keybinding's `key` must be text/],
                ["ui.keybindings.register", { id: "com.example.demo.k", handler: onClick }, /A keybinding's `key` must be text/],
                ["ui.keybindings.register", { id: "com.example.demo.k", key: "  ", handler: onClick }, /must name a key/],
                ["ui.keybindings.register", { id: "com.example.demo.k", key: "ctrl+k", allowInEditable: "yes", handler: onClick }, /`allowInEditable` must be true or false/],
                ["ui.keybindings.registerMany", [{ id: "com.example.demo.k", key: ["ctrl+k"], handler: onClick }], /A keybinding's `key` must be text/],
                ["ui.actions.register", { ...action, shortcut: 42 }, /An action's `shortcut` must be text/],
                ["ui.actions.register", { ...action, label: { toString: "x" } }, /An action's `label` must be text/],
                ["ui.actions.register", { ...action, badge: new Map() }, /An action's `badge` must be text or a number/],
                ["ui.actions.register", { ...action, badge: Number.NaN }, /An action's `badge` must be text or a number/],
                ["ui.actions.register", { ...action, order: "first" }, /An action's `order` must be a number/],
                ["ui.actions.register", { ...action, disabled: 1 }, /An action's `disabled` must be true or false/],
                ["ui.actions.register", { ...action, id: 7 }, /An action's `id` must be text/],
                ["ui.actions.registerMany", [action, { ...action, tooltip: [] }], /An action's `tooltip` must be text/],
                ["ui.actions.registerGroup", { id: "com.example.demo.g", label: 5 }, /An action group's `label` must be text/],
                ["ui.actions.registerGroup", { id: "com.example.demo.g", label: "G", actions: "all" }, /An action group's `actions` must be a list/],
                ["ui.actions.registerGroup", { id: "com.example.demo.g", label: "G", items: [{ id: "com.example.demo.s", label: {}, items: [] }] }, /A submenu's `label` must be text/],
                ["ui.actions.registerGroup", { id: "com.example.demo.g", label: "G", items: [{ id: "com.example.demo.s", label: "S", items: "x" }] }, /A submenu's `items` must be a list/],
                ["ui.panels.register", { id: "com.example.demo.p", title: 42, position: "left", component: 1 }, /A panel's `title` must be text/],
                ["ui.panels.register", { id: "com.example.demo.p", title: "P", position: "nowhere", component: 1 }, /A panel's `position` must be one of "left", "right", "bottom"/],
                ["ui.panels.register", { id: "com.example.demo.p", title: "P", position: "left", component: 1, badge: {} }, /A panel's `badge` must be text or a number/],
                ["ui.panels.registerMany", [{ id: "com.example.demo.p", title: "P", position: "left", component: 1, order: "1" }], /A panel's `order` must be a number/],
                ["ui.editors.open", { id: "com.example.demo.t", title: {}, component: 1 }, /An editor tab's `title` must be text/],
                ["ui.editors.open", { id: "com.example.demo.t", title: "T", component: 1, closable: "no" }, /An editor tab's `closable` must be true or false/],
                ["textEditor.registerPreview", { id: "com.example.demo.v", title: "V", extensions: "md", component: 1 }, /A text editor preview's `extensions` must be a list/],
                ["textEditor.registerAction", { id: "com.example.demo.u", title: "U", extensions: [1], run: onClick }, /A text editor action's `extensions` must be a list of text/],
                ["textEditor.registerLanguage", { id: "com.example.demo.l", extensions: ["x"], monarch: [] }, /A text editor language's `monarch` must be an object/],
                ["story.actions.register", { id: "com.example.demo.s", label: 1, createBlock: onClick }, /A story action's `label` must be text/],
                ["tests.register", { id: 3, run: onClick }, /A test's `id` must be text/],
                ["tests.register", { id: "com.example.demo.t", title: 9, run: onClick }, /A test's `title` must be text/],
                ["blueprintNodes.register", { type: {}, execute: onClick }, /A blueprint node's `type` must be text/],
                ["blueprintNodes.registerDynamicSelectOptionsSource", "com.example.demo.src", [{ value: 1, label: "One" }], /A select option's `value` must be text/],
            ];
            for (const [method, ...rest] of refused) {
                const expected = rest.pop() as RegExp;
                await expect(realmEndpoint.call(method, ...rest), method).rejects.toThrow(expected);
            }
            expect(fake.taken).toEqual({});
            expect(fake.editorOpen).not.toHaveBeenCalled();
            expect(fake.registeredNodes).toEqual([]);
            expect(fake.selectOptions()).toBeUndefined();
        });

        it("builds an action, a menu and a keybinding from their own fields and nothing else", async () => {
            const { realmEndpoint, fake } = await connect();
            await realmEndpoint.call("ui.actions.register", {
                id: "com.example.demo.a", label: "A", tooltip: "Does A", shortcut: "ctrl+shift+a", order: 3, disabled: false,
                visible: true, checked: true, badge: 2, group: "com.example.demo.g", allowInEditable: true, when: "demo.a", onClick,
                // Not a plugin's to say, or not anything at all.
                menuRole: "paste", catalogId: "story.duplicate", surprise: { deep: [1] }, payload: null,
            });
            const action = fake.taken.action[0] as Record<string, unknown>;
            expect(Object.keys(action).sort()).toEqual([
                "allowInEditable", "badge", "checked", "disabled", "group", "id", "label", "onClick", "order", "shortcut", "tooltip", "visible", "when",
            ]);
            expect(action).toMatchObject({ id: "com.example.demo.a", label: "A", shortcut: "ctrl+shift+a", order: 3, badge: 2, checked: true });

            await realmEndpoint.call("ui.actions.registerGroup", {
                id: "com.example.demo.g", label: "Demo", order: 1, menuSlot: "edit", mnemonic: "F",
                actions: [{ id: "com.example.demo.x", label: "X", onClick, menuRole: "copy" }, { separator: true, order: 2, label: "not a row" }],
                items: [{ id: "com.example.demo.s", label: "More", mnemonic: "E", disabledReason: "Says Studio", items: [{ separator: true }] }],
            });
            const group = fake.taken.group[0] as { actions: Array<Record<string, unknown>>; items: Array<Record<string, unknown>> } & Record<string, unknown>;
            expect(Object.keys(group).sort()).toEqual(["actions", "id", "items", "label", "menuSlot", "order"]);
            expect(Object.keys(group.actions[0]!).sort()).toEqual(["id", "label", "onClick"]);
            expect(group.actions[1]).toEqual({ separator: true, order: 2 });
            expect(group.items[0]).toEqual({ id: "com.example.demo.s", label: "More", items: [{ separator: true }] });

            await realmEndpoint.call("ui.keybindings.register", {
                id: "com.example.demo.k", key: "ctrl+k", description: "K", allowInEditable: false, catalogId: "story.duplicate", handler: onClick,
            });
            expect(Object.keys(fake.taken.keybinding[0] as object).sort()).toEqual(["allowInEditable", "description", "handler", "id", "key"]);
        });

        it("decides once what a menu row is: one that opens a submenu carries no `when` and no `onClick` of its own", async () => {
            const { realmEndpoint, fake } = await connect();
            await realmEndpoint.call("ui.actions.registerGroup", {
                id: "com.example.demo.g",
                label: "Demo",
                items: [{
                    id: "com.example.demo.both",
                    label: "Both",
                    // Sent beside `items`, where neither belongs. A function for `when` would be
                    // called with the author's focus each time the menu is drawn.
                    onClick,
                    when: () => true,
                    items: [{ id: "com.example.demo.row", label: "Row", onClick, when: "demo.a" }],
                }],
            });
            const row = (fake.taken.group[0] as { items: Array<Record<string, unknown>> }).items[0]!;
            expect(Object.keys(row).sort()).toEqual(["id", "items", "label"]);
            expect((row.items as Array<Record<string, unknown>>)[0]!.when).toBe("demo.a");
            // And a row that can be pressed has its `when` read wherever in the menu it sits.
            await expect(realmEndpoint.call("ui.actions.registerGroup", {
                id: "com.example.demo.h",
                label: "Demo",
                items: [{ id: "com.example.demo.s", label: "S", items: [{ id: "com.example.demo.r", label: "R", onClick, when: () => true }] }],
            })).rejects.toThrow(/An action's `when` is an expression/);
        });

        it("builds a panel, a tab, a preview and a language the same way", async () => {
            const { realmEndpoint, fake } = await connect();
            await realmEndpoint.call("ui.panels.register", {
                id: "com.example.demo.p", title: "P", position: "bottom", component: 1, order: 2, badge: "3", defaultVisible: true,
                payload: { kept: true }, railAction: null, width: 99999,
            });
            const panel = fake.taken.panel[0] as Record<string, unknown>;
            expect(Object.keys(panel).sort()).toEqual(["badge", "component", "defaultVisible", "icon", "id", "order", "payload", "position", "title"]);
            expect(panel.payload).toEqual({ kept: true });

            await realmEndpoint.call("ui.editors.open", { id: "com.example.demo.t", title: "T", component: 1, modified: true, pinned: true });
            expect(Object.keys(fake.editorOpen.mock.calls[0]![0] as object).sort()).toEqual(["component", "id", "modified", "title"]);

            await realmEndpoint.call("textEditor.registerPreview", { id: "com.example.demo.v", title: "V", extensions: [".md"], component: 1, order: 1 });
            expect(Object.keys(fake.taken.preview[0] as object).sort()).toEqual(["component", "extensions", "id", "title"]);

            await realmEndpoint.call("textEditor.registerLanguage", {
                id: "com.example.demo.l", extensions: ["x"], aliases: ["X"], monarch: { tokenizer: { root: [] } }, loader: "x",
            });
            expect(fake.taken.language[0]).toEqual({ id: "com.example.demo.l", extensions: ["x"], aliases: ["X"], monarch: { tokenizer: { root: [] } } });
        });

        it("gives Studio the same component for a panel registered again under other words", async () => {
            // A title that follows the editor language arrives as the panel registered once more.
            // A new component for it would be a new view to React, and the one on screen - open,
            // scrolled - taken down for a change of words.
            const { realmEndpoint, fake } = await connect();
            const panel = { id: "com.example.demo.p", position: "left", component: 1 };
            await realmEndpoint.call("ui.panels.register", { ...panel, title: "Achievements" });
            await realmEndpoint.call("ui.panels.register", { ...panel, title: "成就" });
            const [first, second] = fake.taken.panel as Array<{ title: string; component: unknown }>;
            expect(second.title).toBe("成就");
            expect(second.component).toBe(first.component);

            // Another panel drawn from the same component is another view, and so is a tab.
            await realmEndpoint.call("ui.panels.register", { ...panel, id: "com.example.demo.q", title: "成就" });
            expect((fake.taken.panel[2] as { component: unknown }).component).not.toBe(first.component);
            await realmEndpoint.call("ui.editors.open", { id: "com.example.demo.p", title: "成就", component: 1 });
            expect((fake.editorOpen.mock.calls[0]![0] as { component: unknown }).component).not.toBe(first.component);

            // A tab opened again under a new title is likewise the tab that is there.
            await realmEndpoint.call("ui.editors.open", { id: "com.example.demo.p", title: "Achievements *", component: 1 });
            expect((fake.editorOpen.mock.calls[1]![0] as { component: unknown }).component)
                .toBe((fake.editorOpen.mock.calls[0]![0] as { component: unknown }).component);
        });

        it("keeps of a words entry and a select option only the text they are made of", async () => {
            const { realmEndpoint, fake } = await connect();
            await realmEndpoint.call("localization.registerWords", [
                { id: "save", text: "Save", context: "File", unitId: "core/save" },
                { id: 7, text: ["x"], context: {} },
            ]);
            const source = fake.taken.words[0] as { list(): unknown };
            expect(source.list()).toEqual([{ id: "save", text: "Save", context: "File" }, {}]);

            await realmEndpoint.call("blueprintNodes.registerDynamicSelectOptionsSource", "com.example.demo.src", [
                { value: "a", label: "A", meta: { hint: "h" }, icon: "x" },
            ]);
            expect(fake.selectOptions()).toEqual([{ value: "a", label: "A", meta: { hint: "h" } }]);
            await expect(realmEndpoint.call("blueprintNodes.registerDynamicSelectOptionsSource", "com.example.demo.src", [
                { value: "a", label: "A", meta: { hint: 1 } },
            ])).rejects.toThrow(/`meta` must hold text/);
        });
    });

    it("sends a context key as it is set, in order with what is registered around it", async () => {
        const { app, fake, settled } = await connect();
        const order: string[] = [];
        fake.contextSet.mockImplementation((key: string) => void order.push(`set ${key}`));
        app.services.ui.context.set("demo.ready", true);
        app.services.ui.actions.register({ id: "com.example.demo.run", label: "Run", onClick: () => undefined, when: "demo.ready" });
        app.services.ui.context.set("demo.count", 3);
        app.services.ui.context.set("demo.ready", null);
        await settled();
        await vi.waitFor(() => expect(fake.contextSet).toHaveBeenCalledTimes(3));
        expect(fake.contextSet.mock.calls).toEqual([["demo.ready", true], ["demo.count", 3], ["demo.ready", null]]);
        expect(order.slice(0, 1)).toEqual(["set demo.ready"]);
        // A key that could not be held never leaves the frame.
        expect(() => app.services.ui.context.set("focus.area", "editor")).toThrow(/Studio's own/);
        expect(() => app.services.ui.context.set("demo.value", {} as never)).toThrow(/A context key holds/);
        expect(() => app.services.ui.context.set("not a key", 1)).toThrow(/A context key is/);
        await settled();
        expect(fake.contextSet).toHaveBeenCalledTimes(3);
    });

    it("refuses contributions that would run inside Studio's page, saying why", async () => {
        const { app } = await connect();
        expect(() => app.services.widgets.register({} as never)).toThrow(REALM_REFUSALS.widgets);
    });

    it("writes to the clipboard for a plugin only just after the author used something of its own", async () => {
        const { app, fake, realmEndpoint, settled, written } = await connect();
        // Nothing pressed: a plugin cannot put something on the clipboard by itself.
        await expect(realmEndpoint.call(REALM_CLIPBOARD_WRITE, "unasked")).rejects.toThrow(/only just after the author/);
        expect(written).toEqual([]);
        // Nor by saying the author pressed or typed something: what a frame says of its own
        // views is not what Studio goes by. The view that stands for no view is on every plugin.
        await realmEndpoint.call("ui.views.pressed", 0).catch(() => undefined);
        await realmEndpoint.call("ui.views.key", 0, { key: "c", code: "KeyC", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, repeat: false });
        await expect(realmEndpoint.call(REALM_CLIPBOARD_WRITE, "unasked")).rejects.toThrow(/only just after the author/);
        expect(written).toEqual([]);

        const copied: unknown[] = [];
        app.services.ui.actions.register({
            id: "com.example.demo.copy",
            label: "Copy",
            onClick: () => void realmEndpoint.call(REALM_CLIPBOARD_WRITE, "the report").then(() => copied.push("ok")),
        } as never);
        await settled();
        (fake.taken.action[0] as { onClick(): void }).onClick();
        await vi.waitFor(() => expect(copied).toEqual(["ok"]));
        expect(written).toEqual(["the report"]);

        // Text only, and not without end.
        await expect(realmEndpoint.call(REALM_CLIPBOARD_WRITE, { not: "text" })).rejects.toThrow(/must be text/);
        // And the press does not last.
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(Date.now() + 60_000);
        await expect(realmEndpoint.call(REALM_CLIPBOARD_WRITE, "later")).rejects.toThrow(/only just after the author/);
        vi.useRealTimers();
        expect(written).toEqual(["the report"]);
    });

    describe("a story action", () => {
        type Kept = {
            id: string;
            label: string;
            params?: unknown;
            createBlock(input: { generateId(): string; initialText?: string }): unknown;
            describe?(params: Record<string, unknown>): string | null | undefined;
        };
        const unlock = (words: (id: unknown) => string = id => `Unlock ${String(id)}`) => ({
            id: "com.example.demo.unlock",
            label: "Unlock",
            keywords: ["unlock"],
            params: [{ key: "achievement", label: "Achievement", kind: "string" as const }],
            createBlock: ({ generateId, initialText }: { generateId(): string; initialText?: string }) => ({
                id: generateId(),
                kind: "action" as const,
                parentId: null,
                childrenIds: [generateId()],
                payload: { action: "plugin", pluginId: "com.example.demo", actionId: "com.example.demo.unlock", params: initialText ? { achievement: initialText } : {} },
            }),
            describe: (params: Record<string, unknown>) => (params.achievement ? words(params.achievement) : null),
        });

        it("registers with Studio as data, and makes its block from the ids Studio generated for it", async () => {
            const { app, fake, settled } = await connect();
            app.services.story.actions.register(unlock() as never);
            await settled();
            const kept = fake.taken.storyAction[0] as Kept;
            expect(kept.id).toBe("com.example.demo.unlock");
            expect(kept.label).toBe("Unlock");
            expect(kept.params).toEqual([{ key: "achievement", label: "Achievement", kind: "string" }]);

            let next = 0;
            const made = kept.createBlock({ generateId: () => `studio-${next++}`, initialText: "ACH_WIN" });
            // On its way: the plugin's code is a message away.
            expect(typeof (made as PromiseLike<unknown>).then).toBe("function");
            await expect(made).resolves.toEqual({
                id: "studio-0",
                kind: "action",
                parentId: null,
                childrenIds: ["studio-1"],
                payload: { action: "plugin", pluginId: "com.example.demo", actionId: "com.example.demo.unlock", params: { achievement: "ACH_WIN" } },
            });
        });

        it("refuses one with no createBlock where it was written, as Studio's own registration does", async () => {
            const { app } = await connect();
            expect(() => app.services.story.actions.register({ id: "com.example.demo.x", label: "X" } as never))
                .toThrow(/must supply createBlock/);
        });

        it("says what a row reads as from the plugin's last answer, and registers again when the answer changes", async () => {
            let prefix = "Unlock";
            const { app, fake, settled } = await connect();
            app.services.story.actions.register(unlock(id => `${prefix} ${String(id)}`) as never);
            await settled();
            const first = fake.taken.storyAction[0] as Kept;
            // Asked while a row is drawn: nothing to say yet, so the row shows the label.
            expect(first.describe!({ achievement: "ACH_WIN" })).toBeUndefined();
            await vi.waitFor(() => expect(fake.taken.storyAction).toHaveLength(2));
            const second = fake.taken.storyAction[1] as Kept;
            expect(second.describe!({ achievement: "ACH_WIN" })).toBe("Unlock ACH_WIN");
            // A row the plugin has nothing to say about stays on the label, and costs no redraw.
            expect(second.describe!({})).toBeUndefined();
            await new Promise(resolve => setTimeout(resolve, 80));
            expect(fake.taken.storyAction).toHaveLength(2);

            // What the plugin says can change under the same params - its language, its catalog.
            prefix = "Award";
            vi.useFakeTimers({ toFake: ["Date"] });
            vi.setSystemTime(Date.now() + 10_000);
            expect(second.describe!({ achievement: "ACH_WIN" })).toBe("Unlock ACH_WIN");
            vi.useRealTimers();
            await vi.waitFor(() => expect(fake.taken.storyAction).toHaveLength(3));
            expect((fake.taken.storyAction[2] as Kept).describe!({ achievement: "ACH_WIN" })).toBe("Award ACH_WIN");
        });

        it("goes when the plugin takes it back", async () => {
            const { app, fake, settled } = await connect();
            const before = fake.cleanups.length;
            const dispose = app.services.story.actions.registerMany([unlock() as never]);
            await settled();
            expect(fake.taken.storyAction).toHaveLength(1);
            void dispose();
            await vi.waitFor(() => expect(fake.cleanups[before]).toHaveBeenCalledTimes(1));
        });
    });

    describe("what a plugin draws", () => {
        const Panel = (): null => null;

        it("registers a panel whose component never crosses: Studio gets a frame to put in its place", async () => {
            const { app, fake, settled, views } = await connect();
            const railAction = vi.fn();
            const dispose = app.services.ui.panels.register({
                id: "com.example.demo.panel",
                title: "Demo",
                icon: "trophy",
                position: "left",
                component: Panel,
                railAction,
                payload: { tab: "all" },
            } as never);
            await settled();

            const registered = fake.taken.panel[0] as Record<string, unknown>;
            expect(registered).toMatchObject({ id: "com.example.demo.panel", title: "Demo", position: "left", payload: { tab: "all" } });
            // Studio's stand-in, not the plugin's function - which stayed where it was.
            expect(typeof registered.component).toBe("function");
            expect(registered.component).not.toBe(Panel);
            expect(views.components).toEqual([Panel]);
            // The icon arrived as markup and is drawn by Studio; nothing of the plugin's renders here.
            expect(registered.icon).toBeTruthy();
            expect(registered.icon).not.toBe("trophy");

            (registered.railAction as (workspace: unknown) => void)({ live: true });
            await vi.waitFor(() => expect(railAction).toHaveBeenCalledTimes(1));
            expect(railAction.mock.calls[0][0]).not.toEqual({ live: true });

            void dispose();
            await vi.waitFor(() => expect(fake.cleanups[0]).toHaveBeenCalledTimes(1));
        });

        it("gives a panel an icon even when its plugin sent none that can be drawn", async () => {
            const { app, fake, settled } = await connect();
            app.services.ui.panels.registerMany([
                { id: "com.example.demo.a", title: "A", position: "left", component: Panel },
                { id: "com.example.demo.b", title: "B", position: "left", component: Panel, icon: "<img src=x onerror=alert(1)>" },
            ] as never);
            await settled();
            const [a, b] = fake.taken.panels[0] as Array<Record<string, unknown>>;
            expect(a.icon).toBeTruthy();
            // Not an <svg>: refused, and Studio's own stand-in icon is used instead.
            expect(JSON.stringify(b.icon)).not.toContain("onerror");
            expect(JSON.stringify(b.icon)).toBe(JSON.stringify(a.icon));
            // One component used twice is one number.
            expect(a.component).not.toBe(b.component);
        });

        it("refuses a view that names no component", async () => {
            const { hostEndpoint, realmEndpoint } = await connect();
            void hostEndpoint;
            await expect(realmEndpoint.call("ui.panels.register", { id: "com.example.demo.p", title: "P", position: "left", component: "Panel" }))
                .rejects.toThrow(/must name the component/);
            await expect(realmEndpoint.call("ui.editors.open", { id: "t", title: "T" })).rejects.toThrow(/must name the component/);
        });

        it("opens a tab the plugin draws, and closes it when the plugin goes", async () => {
            const { app, fake, settled, host } = await connect();
            app.services.ui.editors.open({ id: "com.example.demo.tab", title: "Tab", component: Panel, payload: { n: 1 } } as never, "group-2");
            app.services.ui.editors.open({ id: "com.example.demo.other", title: "Other", component: Panel } as never);
            await settled();
            expect(fake.editorOpen).toHaveBeenCalledTimes(2);
            const [tab, groupId] = fake.editorOpen.mock.calls[0];
            expect(tab).toMatchObject({ id: "com.example.demo.tab", title: "Tab", payload: { n: 1 } });
            expect(typeof tab.component).toBe("function");
            expect(tab.component).not.toBe(Panel);
            expect(groupId).toBe("group-2");

            // One the plugin closed itself is not closed a second time.
            app.services.ui.editors.close("com.example.demo.other");
            await vi.waitFor(() => expect(fake.editorClose).toHaveBeenCalledWith("com.example.demo.other", undefined));
            fake.editorClose.mockClear();

            host.dispose();
            expect(fake.editorClose.mock.calls).toEqual([["com.example.demo.tab"]]);
        });

        describe("among Studio's real tabs", () => {
            const openIds = (store: UIStore): string[] => store.getEditorTabs().map(tab => tab.id).sort();
            const studioTab = (id: string) => ({ id, title: id, component: () => null });

            it("closes a tab the plugin draws in whichever pane the author moved it to", async () => {
                const store = new UIStore();
                const { app, settled, host } = await connect({ store });
                store.openEditorTabInGroup(studioTab("studio.story"));
                app.services.ui.editors.open({ id: "com.example.demo.a", title: "A", component: Panel } as never);
                app.services.ui.editors.open({ id: "com.example.demo.b", title: "B", component: Panel } as never);
                await settled();
                expect(openIds(store)).toEqual(["com.example.demo.a", "com.example.demo.b", "studio.story"]);

                // The author drags both into a split of their own: neither is in the first group now.
                expect(store.splitEditorGroup("main", "horizontal", "com.example.demo.a")).toBe(true);
                const layout = store.getEditorLayout() as { second: { id: string } };
                store.moveEditorTabToGroup("com.example.demo.b", "main", layout.second.id);
                const first = store.getEditorLayout() as { first: { tabs: Array<{ id: string }> } };
                expect(first.first.tabs.map(tab => tab.id)).toEqual(["studio.story"]);

                // Closed by the plugin itself, without naming a group...
                app.services.ui.editors.close("com.example.demo.a");
                await vi.waitFor(() => expect(openIds(store)).toEqual(["com.example.demo.b", "studio.story"]));
                // ...and closed for it when it goes. Nothing of the plugin's is left as an empty tab.
                host.dispose();
                expect(openIds(store)).toEqual(["studio.story"]);
            });

            it("refuses to open over a tab that is not the plugin's, and never closes one", async () => {
                const store = new UIStore();
                const { realmEndpoint, host } = await connect({ store });
                store.openEditorTabInGroup(studioTab("studio.story"));
                const before = store.getEditorTabs()[0];

                await expect(realmEndpoint.call("ui.editors.open", { id: "studio.story", title: "Mine now", component: 1 }))
                    .rejects.toThrow(/already open under the id "studio.story", and it is not this plugin's/);
                expect(store.getEditorTabs()).toEqual([before]);

                // Asked to close it outright, it is refused: a plugin closes the tabs it opened.
                await expect(realmEndpoint.call("ui.editors.close", "studio.story"))
                    .rejects.toThrow(/was not opened by this plugin/);
                await expect(realmEndpoint.call("ui.editors.close", "studio.story", "main"))
                    .rejects.toThrow(/was not opened by this plugin/);
                expect(store.getEditorTabs()).toEqual([before]);
                // A tab that is not there at all is one already closed, and nothing is wrong.
                await realmEndpoint.call("ui.editors.close", "com.example.demo.never-opened");

                // Its own tab it may open again, which is how a tab's payload is updated.
                await realmEndpoint.call("ui.editors.open", { id: "com.example.demo.t", title: "T", component: 1, payload: { n: 1 } });
                await realmEndpoint.call("ui.editors.open", { id: "com.example.demo.t", title: "T", component: 1, payload: { n: 2 } });
                expect(store.getEditorTabs().find(tab => tab.id === "com.example.demo.t")?.payload).toEqual({ n: 2 });

                host.dispose();
                expect(openIds(store)).toEqual(["studio.story"]);
            });

            // Whose a tab is, is a matter of what it draws. An id outlives the tab it named.
            describe("under an id the plugin once opened a tab with", () => {
                const mine = { id: "shared.id", title: "Mine", component: 1 };
                const refusesBoth = async (realmEndpoint: { call(method: string, ...args: unknown[]): Promise<unknown> }) => {
                    await expect(realmEndpoint.call("ui.editors.close", "shared.id")).rejects.toThrow(/was not opened by this plugin/);
                    await expect(realmEndpoint.call("ui.editors.open", { ...mine, title: "Mine again" }))
                        .rejects.toThrow(/already open under the id "shared.id", and it is not this plugin's/);
                };

                it("leaves alone what was opened there after the author closed the plugin's tab", async () => {
                    const store = new UIStore();
                    const { realmEndpoint, host } = await connect({ store });
                    await realmEndpoint.call("ui.editors.open", mine);
                    store.closeEditorTab("shared.id");
                    store.openEditorTabInGroup(studioTab("shared.id"));
                    const studios = store.getEditorTabs();
                    expect(studios).toHaveLength(1);

                    await refusesBoth(realmEndpoint);
                    expect(store.getEditorTabs()).toEqual(studios);
                    host.dispose();
                    expect(store.getEditorTabs()).toEqual(studios);
                });

                it("leaves alone a tab that took the place of the plugin's where it stood", async () => {
                    const store = new UIStore();
                    const { realmEndpoint, host } = await connect({ store });
                    await realmEndpoint.call("ui.editors.open", mine);
                    // Opened over it in the same pane: nothing closed, and the tab is another's now.
                    store.openEditorTabInGroup(studioTab("shared.id"));
                    const studios = store.getEditorTabs();
                    expect(studios).toHaveLength(1);

                    await refusesBoth(realmEndpoint);
                    expect(store.getEditorTabs()).toEqual(studios);
                    host.dispose();
                    expect(store.getEditorTabs()).toEqual(studios);
                });

                it("closes its own tab and not another's of the same id in the next pane", async () => {
                    const store = new UIStore();
                    const { realmEndpoint, host } = await connect({ store });
                    store.openEditorTabInGroup(studioTab("studio.story"));
                    await realmEndpoint.call("ui.editors.open", mine);
                    expect(store.splitEditorGroup("main", "horizontal", "shared.id")).toBe(true);
                    store.openEditorTabInGroup(studioTab("shared.id"), "main");
                    const titles = (): string[] => store.getEditorTabs().map(tab => `${tab.id}: ${tab.title}`).sort();
                    expect(titles()).toEqual(["shared.id: Mine", "shared.id: shared.id", "studio.story: studio.story"]);

                    // With another's tab under the id, it is not the plugin's to open over again.
                    await expect(realmEndpoint.call("ui.editors.open", { ...mine, title: "Mine again" }))
                        .rejects.toThrow(/it is not this plugin's/);
                    await realmEndpoint.call("ui.editors.close", "shared.id");
                    expect(titles()).toEqual(["shared.id: shared.id", "studio.story: studio.story"]);
                    // And with only another's left, there is nothing of the plugin's to close.
                    await expect(realmEndpoint.call("ui.editors.close", "shared.id")).rejects.toThrow(/was not opened by this plugin/);
                    host.dispose();
                    expect(titles()).toEqual(["shared.id: shared.id", "studio.story: studio.story"]);
                });

                it("closes every tab it drew when it goes, the ones in other panes among them", async () => {
                    const store = new UIStore();
                    const { realmEndpoint, host } = await connect({ store });
                    store.openEditorTabInGroup(studioTab("studio.story"));
                    await realmEndpoint.call("ui.editors.open", mine);
                    expect(store.splitEditorGroup("main", "horizontal", "shared.id")).toBe(true);
                    // The same id again, in the first pane this time: two tabs of the plugin's.
                    await realmEndpoint.call("ui.editors.open", { ...mine, title: "Mine too" }, "main");
                    expect(store.getEditorTabs().map(tab => tab.title).sort()).toEqual(["Mine", "Mine too", "studio.story"]);

                    host.dispose();
                    expect(openIds(store)).toEqual(["studio.story"]);
                });
            });
        });

        it("registers a text preview the same way", async () => {
            const { app, fake, settled } = await connect();
            app.services.textEditor.registerPreview({
                id: "com.example.demo.preview",
                extensions: ["md"],
                title: "Preview",
                component: Panel,
            } as never);
            await settled();
            const registered = fake.taken.preview[0] as Record<string, unknown>;
            expect(registered).toMatchObject({ id: "com.example.demo.preview", extensions: ["md"], title: "Preview" });
            expect(typeof registered.component).toBe("function");
            expect(registered.component).not.toBe(Panel);
        });

        it("draws an action's icon from the markup the plugin sent", async () => {
            const { app, fake, settled } = await connect();
            app.services.ui.actions.register({ id: "com.example.demo.act", label: "Act", icon: "star", onClick: () => undefined } as never);
            app.services.ui.actions.register({ id: "com.example.demo.bare", label: "Bare", onClick: () => undefined } as never);
            await settled();
            expect((fake.taken.action[0] as { icon?: unknown }).icon).toBeTruthy();
            expect((fake.taken.action[1] as { icon?: unknown }).icon).toBeUndefined();
        });

        it("ignores a failure reported for a view Studio does not have", async () => {
            const { realmEndpoint, hostErrors } = await connect();
            realmEndpoint.send(REALM_VIEW_FAILED, 99, "boom");
            await realmEndpoint.call("storage.readJson", "x");
            expect(hostErrors).toEqual([]);
        });

        it("sends the words Studio's bundled components say, and again when the language changes", async () => {
            const { fake, host, kitWords, realmEndpoint } = await connect();
            expect(kitWords).toHaveLength(1);
            expect(Object.keys(kitWords[0])).toEqual([
                "common.clear",
                "dialogs.select.placeholder",
                "dialogs.select.searchPlaceholder",
            ]);
            for (const word of Object.values(kitWords[0])) {
                expect(word).toBeTruthy();
            }
            // The same words are not sent twice.
            fake.setLocale("zh");
            host.refresh();
            await realmEndpoint.call("storage.readJson", "x");
            expect(kitWords.length).toBeLessThanOrEqual(2);
        });
    });

    it("runs a plugin node with its inputs read ahead", async () => {
        const { app, fake, settled } = await connect();
        app.services.blueprintNodes.register({
            type: "com.example.demo.join",
            displayName: "Join",
            category: "Demo",
            graphKinds: [],
            isPure: false,
            pins: [
                { id: "in", kind: "input", semantic: "exec" },
                { id: "a", kind: "input", semantic: "data" },
                { id: "b", kind: "input", semantic: "data" },
                { id: "out", kind: "output", semantic: "data" },
            ],
            execute: (ctx: { params: Record<string, unknown>; resolveInput?: (pinId: string) => unknown; game: { log: unknown } }) => ({
                out: `${String(ctx.resolveInput?.("a"))}+${String(ctx.resolveInput?.("b"))}+${String(ctx.params.sep)}`,
                hasGame: typeof ctx.game.log === "function",
            }),
        } as never);
        await settled();
        const def = fake.registeredNodes[0] as { type: string; execute: (ctx: unknown) => Promise<unknown> };
        expect(def.type).toBe("com.example.demo.join");
        const asked: string[] = [];
        const result = await def.execute({
            params: { sep: "-" },
            resolveInput: (pinId: string) => {
                asked.push(pinId);
                return pinId.toUpperCase();
            },
            game: { live: true },
        });
        expect(asked).toEqual(["a", "b"]);
        expect(result).toEqual({ out: "A+B+-", hasGame: true });
    });

    it("reports a registration Studio refused once the plugin's setup has settled", async () => {
        const { app, settled } = await connect();
        app.services.blueprintNodes.register({ type: "undeclared", pins: [], execute: () => undefined } as never);
        await expect(settled()).rejects.toThrow(/not declared in the manifest/);
    });

    it("answers a dynamic select from the list the plugin last pushed", async () => {
        const { app, fake, settled } = await connect();
        let options = [{ value: "a", label: "A" }];
        const dispose = app.services.blueprintNodes.registerDynamicSelectOptionsSource("demo.items", () => options);
        await settled();
        expect(fake.selectOptions()).toEqual([{ value: "a", label: "A" }]);

        options = [{ value: "a", label: "A" }, { value: "b", label: "B" }];
        app.services.blueprintNodes.notifyDynamicSelectOptionsChanged();
        await vi.waitFor(() => expect(fake.notifySelectChanged).toHaveBeenCalledTimes(1));
        expect(fake.selectOptions()).toEqual(options);

        void dispose();
        await vi.waitFor(() => expect(fake.cleanups.at(-1)).toHaveBeenCalledTimes(1));
    });

    it("offers words for translation from the list the plugin last pushed", async () => {
        const { app, fake, settled } = await connect();
        let words = [{ id: "k1", text: "One" }];
        let changed: (() => void) | undefined;
        app.services.localization.registerWords({
            list: () => words as never,
            subscribe: listener => {
                changed = listener;
                return () => undefined;
            },
        });
        await settled();
        const source = fake.taken.words[0] as { list(): unknown; subscribe(listener: () => void): () => void };
        expect(source.list()).toEqual([{ id: "k1", text: "One" }]);
        const hostListener = vi.fn();
        source.subscribe(hostListener);

        words = [{ id: "k1", text: "One" }, { id: "k2", text: "Two" }];
        changed!();
        await vi.waitFor(() => expect(hostListener).toHaveBeenCalledTimes(1));
        expect(source.list()).toEqual(words);
    });

    it("registers inline text effects again when the editor language changes", async () => {
        const { app, fake, settled } = await connect();
        const t = app.services.i18n.createTranslator({ messages: { en: { shake: "Shake" }, ja: { shake: "ゆれ" } } });
        app.services.inlineTextEffects.register({
            type: "com.example.demo.shake",
            get label() {
                return t.t("shake");
            },
        } as never);
        await settled();
        expect(fake.taken.effect).toEqual([{ type: "com.example.demo.shake", label: "Shake" }]);

        fake.setLocale("ja");
        await vi.waitFor(() => expect(fake.taken.effect).toHaveLength(2));
        expect(fake.taken.effect[1]).toEqual({ type: "com.example.demo.shake", label: "ゆれ" });
        await vi.waitFor(() => expect(fake.cleanups[0]).toHaveBeenCalledTimes(1));
    });

    it("runs a plugin's test with everything Studio's own run context offers, the game it launched included", async () => {
        const { app, fake, settled } = await connect();
        const heard: unknown[] = [];
        app.services.tests.register({
            id: "com.example.demo.t",
            title: { text: "Demo" },
            presentation: "windowed",
            requires: ["project.read", "game.launch"],
            run: async ctx => {
                ctx.log("info", { text: "starting" });
                ctx.progress({ completed: 1, total: 2 });
                const stories = await ctx.project!.listStories();
                const session = await ctx.game!.launch({ network: "blocked" });
                const stop = session.onEvent(event => void heard.push(event));
                const reached = await session.sendCommand({ kind: "advance" } as never);
                await session.stop();
                const exit = await session.waitForExit();
                await stop();
                ctx.report({ severity: "info", message: { text: `${session.id} ${exit.reason}` } });
                return { status: "passed", summary: { text: `${stories.length} ${reached} ${ctx.parameters.route}` } };
            },
        });
        await settled();

        /** Of a class, as the session Studio hands a test is. */
        class Session {
            private exit: ((value: unknown) => void)[] = [];
            private gone: unknown = null;
            public readonly stopped = vi.fn();
            public readonly commands: unknown[] = [];
            constructor(public readonly id: string) {}
            onEvent(listener: (event: unknown) => void) {
                listener({ kind: "console", line: "hello" });
                return this.stopped;
            }
            async sendCommand(command: unknown) {
                this.commands.push(command);
                return true;
            }
            waitForExit() {
                return this.gone ? Promise.resolve(this.gone) : new Promise(resolve => this.exit.push(resolve));
            }
            async stop() {
                this.gone = { reason: "stopped-by-host", code: null, signal: null };
                this.exit.forEach(resolve => resolve(this.gone));
            }
        }
        const session = new Session("session-1");
        const launch = vi.fn(async () => session);
        const ctx = {
            runId: "r1",
            protocolVersion: 2,
            signal: new AbortController().signal,
            parameters: { route: "a" },
            log: vi.fn(),
            progress: vi.fn(),
            report: vi.fn(),
            project: { projectPath: "C:/game", listStories: async () => [{ id: "s", name: "S" }], listScenes: async () => [] },
            game: { launch },
        };
        const [definition] = fake.taken.test as [{ run(ctx: unknown): Promise<unknown> }];
        await expect(definition.run(ctx)).resolves.toEqual({ status: "passed", summary: { text: "1 true a" } });
        expect(launch).toHaveBeenCalledWith({ network: "blocked" });
        expect(session.commands).toEqual([{ kind: "advance" }]);
        expect(heard).toEqual([{ kind: "console", line: "hello" }]);
        expect(ctx.log).toHaveBeenCalledWith("info", { text: "starting" });
        expect(ctx.progress).toHaveBeenCalledWith({ completed: 1, total: 2 });
        expect(ctx.report).toHaveBeenCalledWith({ severity: "info", message: { text: "session-1 stopped-by-host" } });
        expect(session.stopped).toHaveBeenCalledTimes(1);
    });

    it("hands a test only what it declared", async () => {
        const { app, fake, settled } = await connect();
        let offered: string[] = [];
        app.services.tests.register({
            id: "com.example.demo.t",
            title: { text: "Demo" },
            presentation: "headless",
            run: async ctx => {
                offered = Object.keys(ctx).filter(key => key === "game" || key === "project");
                return { status: "passed" };
            },
        });
        await settled();
        const [definition] = fake.taken.test as [{ run(ctx: unknown): Promise<unknown> }];
        await definition.run({ runId: "r", protocolVersion: 2, signal: new AbortController().signal, parameters: {}, log: vi.fn(), progress: vi.fn(), report: vi.fn() });
        expect(offered).toEqual([]);
    });

    it("passes a text editor action the text, and writes back only what the plugin set", async () => {
        const { app, fake, settled } = await connect();
        app.services.textEditor.registerAction({
            id: "com.example.demo.upper",
            title: "Upper",
            run: (ctx: { fileName: string; getText(): string; setText(text: string): void }) => {
                if (ctx.fileName.endsWith(".txt")) {
                    ctx.setText(ctx.getText().toUpperCase());
                }
            },
        } as never);
        await settled();
        const action = fake.taken.textAction[0] as { run: (ctx: unknown) => Promise<void> };
        const setText = vi.fn();
        await action.run({ assetId: "a", fileName: "notes.txt", encoding: "utf-8", getText: () => "abc", setText });
        expect(setText).toHaveBeenCalledWith("ABC");
        setText.mockClear();
        await action.run({ assetId: "a", fileName: "notes.md", encoding: "utf-8", getText: () => "abc", setText });
        expect(setText).not.toHaveBeenCalled();
    });

    it("forwards privileged calls, and cancels a subscription on the host", async () => {
        const { app, fake } = await connect();
        const privileged = app.privileged as unknown as {
            fs: { stat(path: string): Promise<unknown> };
            agent: { network: { onFrame(handler: (frame: unknown) => void): { cancel(): void } } };
        };
        await expect(privileged.fs.stat("a.txt")).resolves.toEqual({ path: "a.txt", size: 3 });
        expect(fake.stat).toHaveBeenCalledWith("a.txt");

        const frames: unknown[] = [];
        const token = privileged.agent.network.onFrame(frame => void frames.push(frame));
        await vi.waitFor(() => expect(fake.frameHandlers).toHaveLength(1));
        fake.frameHandlers[0]({ requestId: "r1", chunk: "x" });
        await vi.waitFor(() => expect(frames).toEqual([{ requestId: "r1", chunk: "x" }]));
        token.cancel();
        await vi.waitFor(() => expect(fake.frameSubscription.cancel).toHaveBeenCalledTimes(1));
    });

    it("reaches nothing that is not in the host's table", async () => {
        const { realmEndpoint } = await connect();
        for (const name of ["services.get", "privileged", "privileged.constructor", "privileged.fs", "app", "workspace.getContext"]) {
            await expect(realmEndpoint.call(name)).rejects.toThrow(/no such method/);
        }
    });

    describe("notifications sent faster than the corner of the window shows them", () => {
        afterEach(() => {
            vi.useRealTimers();
        });
        const shown = (fake: { notifications: Record<string, { mock: { calls: unknown[][] } }> }): string[] =>
            ["info", "success", "warning", "error"].flatMap(level => fake.notifications[level].mock.calls.map(call => `${level}: ${String(call[0])}`));

        it("shows the first few at once, then the last one sent, when there is room for it", async () => {
            vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
            const { realmEndpoint, fake, hostErrors } = await connect();
            for (let turn = 1; turn <= REALM_NOTIFICATIONS_AT_ONCE; turn += 1) {
                realmEndpoint.send("ui.notifications.info", `step ${turn}`);
            }
            for (let turn = 1; turn <= 200; turn += 1) {
                realmEndpoint.send("ui.notifications.info", `more ${turn}`);
            }
            realmEndpoint.send("ui.notifications.error", "it failed");
            await realmEndpoint.call("storage.readJson", "x");
            expect(shown(fake)).toEqual(["info: step 1", "info: step 2", "info: step 3", "info: step 4", "info: step 5"]);
            // Said to the plugin once, and not two hundred times.
            expect(hostErrors).toHaveLength(1);
            expect(hostErrors[0]).toMatch(/a few notifications at a time/);

            // Not before there is room...
            vi.advanceTimersByTime(REALM_NOTIFICATION_EVERY_MS - 1);
            expect(shown(fake)).toHaveLength(5);
            // ...and then what was said last, which is what there is to know.
            vi.advanceTimersByTime(1);
            expect(shown(fake).slice(5)).toEqual(["error: it failed"]);
            vi.advanceTimersByTime(60_000);
            expect(shown(fake)).toHaveLength(6);
        });

        it("has room again for a few at once after a quiet while", async () => {
            vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
            const { realmEndpoint, fake, hostErrors } = await connect();
            for (let turn = 1; turn <= REALM_NOTIFICATIONS_AT_ONCE + 1; turn += 1) {
                realmEndpoint.send("ui.notifications.info", `first ${turn}`);
            }
            await realmEndpoint.call("storage.readJson", "x");
            vi.advanceTimersByTime(REALM_NOTIFICATIONS_AT_ONCE * REALM_NOTIFICATION_EVERY_MS + REALM_NOTIFICATION_EVERY_MS);
            expect(shown(fake)).toHaveLength(REALM_NOTIFICATIONS_AT_ONCE + 1);
            for (let turn = 1; turn <= REALM_NOTIFICATIONS_AT_ONCE; turn += 1) {
                realmEndpoint.send("ui.notifications.success", `second ${turn}`);
            }
            await realmEndpoint.call("storage.readJson", "x");
            expect(shown(fake)).toHaveLength(2 * REALM_NOTIFICATIONS_AT_ONCE + 1);
            expect(hostErrors).toHaveLength(1);
        });

        it("waits out the rest when it is woken before there is room", async () => {
            // The timer and the clock are two things, and need not agree.
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            let time = 1_000_000;
            vi.spyOn(Date, "now").mockImplementation(() => time);
            const { realmEndpoint, fake } = await connect();
            for (let turn = 1; turn <= REALM_NOTIFICATIONS_AT_ONCE + 1; turn += 1) {
                realmEndpoint.send("ui.notifications.info", `step ${turn}`);
            }
            await realmEndpoint.call("storage.readJson", "x");
            vi.advanceTimersByTime(REALM_NOTIFICATION_EVERY_MS);
            expect(shown(fake)).toHaveLength(REALM_NOTIFICATIONS_AT_ONCE);
            time += REALM_NOTIFICATION_EVERY_MS;
            vi.advanceTimersByTime(REALM_NOTIFICATION_EVERY_MS);
            expect(shown(fake)).toHaveLength(REALM_NOTIFICATIONS_AT_ONCE + 1);
        });

        it("shows nothing for a plugin that has gone", async () => {
            vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
            const { realmEndpoint, fake, host } = await connect();
            for (let turn = 1; turn <= REALM_NOTIFICATIONS_AT_ONCE + 3; turn += 1) {
                realmEndpoint.send("ui.notifications.info", `step ${turn}`);
            }
            await realmEndpoint.call("storage.readJson", "x");
            host.dispose();
            vi.advanceTimersByTime(60_000);
            expect(shown(fake)).toHaveLength(REALM_NOTIFICATIONS_AT_ONCE);
        });
    });

    it("truncates a notification and treats it as text", async () => {
        const { app, fake } = await connect();
        app.services.ui.notifications.warning("x".repeat(5000));
        await vi.waitFor(() => expect(fake.notifications.warning).toHaveBeenCalledTimes(1));
        expect((fake.notifications.warning.mock.calls[0][0] as string).length).toBe(2001);
    });

    it("builds an object URL in the plugin's own realm from the asset's bytes", async () => {
        const { app, fake } = await connect();
        // The copy the plugin holds says where the bytes live; Studio reads its own record instead.
        const forged = { id: "a1", type: "image", source: "remote", meta: { url: "https://example.invalid/x" } };
        const url = await app.services.assets.createObjectUrl(forged as never);
        expect(fake.fetched).toEqual([{ id: "a1", type: "image", name: "bg.png" }]);
        await expect(app.services.assets.createObjectUrl({ id: "nope", type: "image" } as never)).rejects.toThrow(/No such asset/);
        expect(url.startsWith("blob:")).toBe(true);
        const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
        expect([...bytes]).toEqual([1, 2, 3]);
        app.services.assets.revokeObjectUrl(url);
    });

    it("takes back every registration when the host side is disposed", async () => {
        const { app, fake, host, settled } = await connect();
        app.services.ui.actions.register({ id: "a", onClick: () => undefined } as never);
        app.services.ui.keybindings.register({ id: "k", key: "ctrl+k", handler: () => undefined } as never);
        app.services.agent.registerTool({ name: "t" } as never);
        app.services.references.onQuote(() => undefined);
        await settled();
        expect(fake.followers()).toBe(3);
        expect(fake.quoteFollowers()).toBe(1);
        host.dispose();
        for (const cleanup of fake.cleanups) {
            expect(cleanup).toHaveBeenCalledTimes(1);
        }
        expect(fake.followers()).toBe(0);
        expect(fake.quoteFollowers()).toBe(0);
    });
});
