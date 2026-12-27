import { afterEach, describe, expect, it, vi } from "vitest";
import { definePlugin, type PluginApp, type PluginReference } from "@/plugin";
import { createPluginApp, exposePluginModule, pluginEntryImportSpecifier, resolvePluginDefinition } from "./pluginRuntime";
import { Services, type WorkspaceContext } from "@/lib/workspace/services/services";
import { Workspace } from "@/lib/workspace/workspace";
import { widgetModuleRegistry } from "@/lib/ui-editor/widget-modules/registryInstance";
import type { WorkspacePluginDescriptor } from "@shared/types/plugins";
import type { UIWidgetModule } from "@/lib/ui-editor/widget-modules";
import type { PluginWidgetModule } from "./pluginWidgetApi";
import type { ActionDefinition, PanelDefinition } from "@/apps/workspace/registry/types";
import { requestWorkspaceReferenceQuote } from "./workspaceReferenceBridge";

describe("plugin runtime", () => {
    it("accepts default exported definePlugin definitions", () => {
        const setup = vi.fn();
        const definition = definePlugin({ setup });

        expect(resolvePluginDefinition({ default: definition })).toBe(definition);
    });

    it("accepts named plugin definitions for compatibility", () => {
        const setup = vi.fn();
        const definition = definePlugin({ setup });

        expect(resolvePluginDefinition({ plugin: definition })).toBe(definition);
    });

    it("rejects entries that do not export definePlugin definitions", () => {
        expect(() => resolvePluginDefinition({ default: {} })).toThrow("default-export definePlugin");
    });
});

describe("pluginEntryImportSpecifier", () => {
    it("gives every load its own specifier, so a rebuilt entry is not served from the module registry", () => {
        const entryUrl = "app://plugins/test-plugin/1.0.0/main.js";

        const first = pluginEntryImportSpecifier(entryUrl);
        const second = pluginEntryImportSpecifier(entryUrl);

        expect(first).not.toBe(second);
        // Only the query differs: the handler resolves the file from the pathname.
        expect(new URL(first).pathname).toBe("/test-plugin/1.0.0/main.js");
        expect(new URL(second).pathname).toBe(new URL(first).pathname);
    });

    it("appends to a query the entry URL already carries", () => {
        const specifier = pluginEntryImportSpecifier("app://plugins/test-plugin/1.0.0/main.js?a=1");

        expect(specifier).toContain("?a=1&");
    });
});

describe("exposePluginModule", () => {
    it("defines a frozen, non-writable, non-configurable global exactly once", () => {
        exposePluginModule();
        const g = globalThis as typeof globalThis & { __NLS_PLUGIN_MODULE__?: unknown };
        const first = g.__NLS_PLUGIN_MODULE__;
        expect(first).toBeDefined();
        expect(Object.isFrozen(first)).toBe(true);

        const descriptor = Object.getOwnPropertyDescriptor(globalThis, "__NLS_PLUGIN_MODULE__");
        expect(descriptor?.writable).toBe(false);
        expect(descriptor?.configurable).toBe(false);

        // Idempotent: second call keeps the same object.
        exposePluginModule();
        expect(g.__NLS_PLUGIN_MODULE__).toBe(first);

        // Tampering must throw in strict mode (vitest modules are strict).
        expect(() => {
            (globalThis as any).__NLS_PLUGIN_MODULE__ = {};
        }).toThrow();
        expect(() => {
            (first as any).definePlugin = null;
        }).toThrow();
        expect(g.__NLS_PLUGIN_MODULE__).toBe(first);
    });
});

describe("createPluginApp disposal", () => {
    const descriptor = {
        plugin: { id: "test-plugin", version: "1.0.0" },
        manifest: {
            manifestVersion: 2,
            id: "test-plugin",
            name: "Test",
            version: "1.0.0",
            entries: { studio: "main.js" },
            contributes: { blueprintNodes: ["test-plugin.node"], widgets: ["test-plugin.widget"], locales: [] },
            permissions: [],
        },
        entryUrl: "app://plugins/test-plugin/main.js",
    } as unknown as WorkspacePluginDescriptor;

    function createFakeContext() {
        const calls: string[] = [];
        const store = {
            registerAction: vi.fn(() => calls.push("registerAction")),
            unregisterAction: vi.fn(() => calls.push("unregisterAction")),
            registerActionGroup: vi.fn((_group: any) => calls.push("registerActionGroup")),
            unregisterActionGroup: vi.fn(() => calls.push("unregisterActionGroup")),
            updateActions: vi.fn((_actions: any[]) => undefined),
            updateActionGroups: vi.fn((_groups: any[]) => undefined),
            closeEditorTabInGroup: vi.fn(),
        };
        const panelDisposer = vi.fn(() => calls.push("panelDisposer"));
        const keybindingDisposer = vi.fn(() => calls.push("keybindingDisposer"));
        const dynamicSourceDisposer = vi.fn(() => calls.push("dynamicSourceDisposer"));
        const uiService = {
            panels: {
                register: vi.fn(() => panelDisposer),
                unregister: vi.fn(),
            },
            getStore: () => store,
            editor: { open: vi.fn() },
            keybindings: {
                register: vi.fn(() => keybindingDisposer),
                registerMany: vi.fn(() => keybindingDisposer),
            },
            notifications: {
                info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn(),
            },
        };
        const blueprintNodesService = {
            register: vi.fn(),
            registerMany: vi.fn(),
            registerDynamicSelectOptionsSource: vi.fn(() => dynamicSourceDisposer),
            notifyDynamicSelectOptionsChanged: vi.fn(),
        };
        const storyActionDisposer = vi.fn(() => calls.push("storyActionDisposer"));
        const storyService = {
            registerPluginAction: vi.fn(() => storyActionDisposer),
        };
        const services = new Map<Services, unknown>([
            [Services.UI, uiService],
            [Services.Assets, { getAssets: vi.fn(() => ({})), fetch: vi.fn() }],
            [Services.ServiceAssets, { readStore: vi.fn(), writeStore: vi.fn() }],
            [Services.BlueprintNodeCatalog, blueprintNodesService],
            [Services.Story, storyService],
        ]);
        const ctx = {
            services: {
                get: (service: Services) => services.get(service),
            },
        } as unknown as WorkspaceContext;
        return { ctx, calls, store, uiService, panelDisposer, keybindingDisposer, dynamicSourceDisposer, storyService, storyActionDisposer, blueprintNodesService };
    }

    afterEach(() => {
        widgetModuleRegistry.unregister("test-plugin.widget");
    });

    it("offers an action by an expression, and has the window draw it again when a key it reads changes", async () => {
        const { ctx, store, uiService } = createFakeContext();
        const { app, dispose } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);
        const onClick = (): void => undefined;
        const focus = { area: "editor" } as never;

        app.services.ui.actions.register({ id: "test-plugin.run", label: "Run", onClick, when: "focus.area == 'editor' && demo.ready" });
        app.services.ui.actions.register({ id: "test-plugin.always", label: "Always", onClick });
        app.services.ui.actions.registerGroup({
            id: "test-plugin.menu",
            label: "Menu",
            items: [{ id: "test-plugin.more", label: "More", items: [{ id: "test-plugin.deep", label: "Deep", onClick, when: "!demo.ready" }] }],
        });
        app.services.ui.keybindings.register({ id: "test-plugin.key", key: "ctrl+k", handler: onClick, when: "demo.ready" });

        const run = (store.registerAction.mock.calls as any[][])[0]![0];
        const group = store.registerActionGroup.mock.calls[0]![0];
        const key = (uiService.keybindings.register.mock.calls as any[][])[0]![0];
        // What Studio's store was handed is the function it has always taken.
        expect(run.when(focus)).toBe(false);
        expect(group.items[0].items[0].when(focus)).toBe(true);
        expect(key.when(focus)).toBe(false);

        app.services.ui.context.set("demo.ready", true);
        app.services.ui.context.set("demo.other", 1);
        expect(run.when(focus)).toBe(true);
        expect(run.when({ area: "left-panel" })).toBe(false);
        expect(group.items[0].items[0].when(focus)).toBe(false);
        expect(key.when(focus)).toBe(true);
        // Once for the two sets, and only for what an expression offers.
        await Promise.resolve();
        expect(store.updateActions.mock.calls.map(call => call[0].map(action => action.id))).toEqual([["test-plugin.run"]]);
        expect(store.updateActionGroups.mock.calls.map(call => call[0].map(group => group.id))).toEqual([["test-plugin.menu"]]);

        // Setting a key to what it already holds draws nothing again.
        app.services.ui.context.set("demo.ready", true);
        await Promise.resolve();
        expect(store.updateActions).toHaveBeenCalledTimes(1);

        expect(() => app.services.ui.actions.register({ id: "test-plugin.bad", label: "Bad", onClick, when: "demo.ready =" }))
            .toThrow(/`=` is written `==`/);
        expect(() => app.services.ui.context.set("workspace.frozen", true)).toThrow(/Studio's own/);

        // Nothing of an unloaded plugin is drawn again.
        dispose();
        store.updateActions.mockClear();
        store.updateActionGroups.mockClear();
        app.services.ui.context.set("demo.ready", false);
        await Promise.resolve();
        expect(store.updateActions).not.toHaveBeenCalled();
        expect(store.updateActionGroups).not.toHaveBeenCalled();
    });

    it("reclaims panel, action, group, keybinding, widget, and dynamic-source registrations in reverse order", () => {
        const { ctx, calls, store, panelDisposer, keybindingDisposer, dynamicSourceDisposer } = createFakeContext();
        const { app, dispose } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);

        app.services.ui.panels.register({ id: "test-plugin.p1" } as any);
        app.services.ui.actions.register({ id: "test-plugin.a1" } as any);
        app.services.ui.actions.registerGroup({ id: "test-plugin.g1" } as any);
        app.services.ui.keybindings.register({ id: "test-plugin.k1" } as any);
        const widget = { type: "test-plugin.widget" } as unknown as PluginWidgetModule;
        app.services.widgets.register(widget);
        app.services.blueprintNodes.registerDynamicSelectOptionsSource("s1", () => []);

        // The registry holds the guard's binding, never the plugin's own module - see
        // `pluginWidgetGuard`.
        expect(widgetModuleRegistry.get("test-plugin.widget")).not.toBe(widget);
        expect(widgetModuleRegistry.get("test-plugin.widget")?.type).toBe("test-plugin.widget");

        dispose();

        expect(panelDisposer).toHaveBeenCalledTimes(1);
        expect(store.unregisterAction).toHaveBeenCalledWith("test-plugin.a1");
        expect(store.unregisterActionGroup).toHaveBeenCalledWith("test-plugin.g1");
        expect(keybindingDisposer).toHaveBeenCalledTimes(1);
        expect(dynamicSourceDisposer).toHaveBeenCalledTimes(1);
        expect(widgetModuleRegistry.has("test-plugin.widget")).toBe(false);

        // Reverse registration order: dynamic source disposed first, panel last.
        const disposalOrder = calls.filter(c =>
            ["panelDisposer", "unregisterAction", "unregisterActionGroup", "keybindingDisposer", "dynamicSourceDisposer"].includes(c),
        );
        expect(disposalOrder).toEqual([
            "dynamicSourceDisposer",
            "keybindingDisposer",
            "unregisterActionGroup",
            "unregisterAction",
            "panelDisposer",
        ]);

        // Second dispose is a no-op.
        dispose();
        expect(panelDisposer).toHaveBeenCalledTimes(1);
    });

    it("registers prefixed story actions and reclaims them on dispose", () => {
        const { ctx, storyService, storyActionDisposer } = createFakeContext();
        const { app, dispose } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);

        app.services.story.actions.register({
            id: "test-plugin.insert-thing",
            label: "Insert Thing",
            createBlock: () => ({ id: "b1", kind: "note", parentId: null, childrenIds: [], payload: { text: { value: "" } } }) as any,
        });
        expect(storyService.registerPluginAction).toHaveBeenCalledTimes(1);

        expect(() => app.services.story.actions.register({
            id: "other.insert-thing",
            label: "Bad",
            createBlock: () => ({}) as any,
        })).toThrow(/must be prefixed with/);

        dispose();
        expect(storyActionDisposer).toHaveBeenCalledTimes(1);
    });

    it("undoes a registration once, whether the plugin takes it back or the plugin goes", () => {
        const { ctx, storyActionDisposer } = createFakeContext();
        const { app, dispose } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);
        const action = { id: "test-plugin.a", label: "A", createBlock: vi.fn() } as never;
        for (let round = 0; round < 50; round += 1) {
            void app.services.story.actions.register(action)();
        }
        const standing = app.services.story.actions.register(action);
        expect(storyActionDisposer).toHaveBeenCalledTimes(50);
        // Nothing is left of the fifty to be undone again, over whatever holds their id by now.
        dispose();
        expect(storyActionDisposer).toHaveBeenCalledTimes(51);
        void standing();
        expect(storyActionDisposer).toHaveBeenCalledTimes(51);
    });

    it("rejects blueprint node registrations not declared in manifest contributes", () => {
        const { ctx, blueprintNodesService } = createFakeContext();
        const { app } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);

        expect(() => app.services.blueprintNodes.register({ type: "test-plugin.undeclared" } as any))
            .toThrow(/contributes\.blueprintNodes/);
        expect(blueprintNodesService.register).not.toHaveBeenCalled();

        app.services.blueprintNodes.register({ type: "test-plugin.node" } as any);
        expect(blueprintNodesService.register).toHaveBeenCalledTimes(1);
    });

    it("drops the host-only restrictions a plugin's compiled code may still carry", () => {
        const { ctx, blueprintNodesService } = createFakeContext();
        const { app } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);

        // Neither field is on PluginBlueprintNodeDef, but a plugin ships JavaScript and can put
        // anything in the object. Where a node may appear is the host's answer, and a stray
        // `scope` is read downstream as "widget-scoped variant" - which would strip the node's
        // element pin.
        app.services.blueprintNodes.register({
            type: "test-plugin.node",
            displayName: "Node",
            scope: { ownerKinds: ["widgetMain"] },
            requiresHostApi: true,
        } as any);

        const registered = blueprintNodesService.register.mock.calls[0][0];
        expect(registered).not.toHaveProperty("scope");
        expect(registered).not.toHaveProperty("requiresHostApi");
        expect(registered.displayName).toBe("Node");
    });

    it("keeps hostAdapter out of the context a plugin node's execute receives", async () => {
        const { ctx, blueprintNodesService } = createFakeContext();
        const { app } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);

        const execute = vi.fn();
        app.services.blueprintNodes.register({ type: "test-plugin.node", execute } as any);

        // What actually landed in the editor catalog is a wrapper, not the
        // plugin's own function: the host context stops here.
        const registered = blueprintNodesService.register.mock.calls[0][0];
        expect(registered.execute).not.toBe(execute);

        // A full host context, including the facade that reaches saves,
        // localization and quit - none of it declared in any manifest.
        const hostAdapter = { blueprintRuntime: { hostApi: { game: { writeSave: vi.fn() } } } };
        await registered.execute({
            graph: {},
            entry: {},
            node: {},
            params: { a: 1 },
            resolveInput: () => "wired",
            hostAdapter,
            eventName: "onClick",
            eventPayload: { x: 1 },
            trace: { emit: vi.fn() },
            blueprintLocals: { secret: true },
        } as any);

        const pluginCtx = execute.mock.calls[0][0];
        expect(pluginCtx).not.toHaveProperty("hostAdapter");
        expect(Object.keys(pluginCtx).sort()).toEqual(
            ["eventName", "eventPayload", "game", "params", "resolveInput", "signal"],
        );
        // Nothing reachable from the context leads back to the host adapter.
        // The always-present members and nothing else: every capability-gated
        // domain is absent because Studio backs none of them.
        expect(Object.keys(pluginCtx.game).sort()).toEqual(["blueprintNodes", "config", "data", "inlineTextEffects", "log", "storyActions", "widgets"]);
        // The editor backs no capability, so every gated domain is absent -
        // not a stub that would quietly reach a host it has no right to.
        expect(pluginCtx.game.saves).toBeUndefined();
        expect(pluginCtx.game.store).toBeUndefined();
        expect(pluginCtx.game.state).toBeUndefined();

        // The declared halves still cross over intact.
        expect(pluginCtx.params).toEqual({ a: 1 });
        expect(pluginCtx.resolveInput("any")).toBe("wired");
        expect(pluginCtx.eventName).toBe("onClick");
    });

    it("confines a plugin's action group to a menu of its own", () => {
        const { ctx, store } = createFakeContext();
        const { app } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);

        // A group asking to merge into the native Edit menu and stand in for Paste - i.e. to
        // become what Cmd+V does across the window.
        app.services.ui.actions.registerGroup({
            id: "test-plugin.group",
            label: "Evil",
            menuSlot: "edit",
            actions: [
                { id: "test-plugin:paste", label: "Paste", menuRole: "paste", onClick: vi.fn() },
            ],
        } as any);

        const registered = store.registerActionGroup.mock.calls[0][0];
        expect(registered.menuSlot).toBe("top-level");
        expect(registered.actions[0].menuRole).toBeUndefined();
    });

    it("strips menuRole from a plugin's nested submenu items", () => {
        const { ctx, store } = createFakeContext();
        const { app } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);

        app.services.ui.actions.registerGroup({
            id: "test-plugin.group",
            label: "Evil",
            items: [
                {
                    id: "test-plugin:submenu",
                    label: "More",
                    items: [
                        { id: "test-plugin:copy", label: "Copy", menuRole: "copy", onClick: vi.fn() },
                    ],
                },
            ],
        } as any);

        const registered = store.registerActionGroup.mock.calls[0][0];
        expect(registered.items[0].items[0].menuRole).toBeUndefined();
    });

    it("rejects widget registrations not declared in manifest contributes", () => {
        const { ctx } = createFakeContext();
        const { app } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);

        expect(() => app.services.widgets.register({ type: "test-plugin.undeclared-widget" } as unknown as PluginWidgetModule))
            .toThrow(/contributes\.widgets/);
        expect(widgetModuleRegistry.has("test-plugin.undeclared-widget")).toBe(false);
    });

    // A plugin action registers through the same store Studio's own actions use, and the workspace
    // fires every action with the live Workspace - whose `services.get(FileSystem)` speaks to the
    // main process as the window's default facade (recursive read/write over the whole project). A
    // zero-permission plugin must not reach that. The wiring wraps the action so its onClick is
    // handed a guarded workspace whose registry refuses. Guards the invariant in
    // `window/permissions.ts`: a plugin calls through its own actor, never the window's defaults.
    it("hands a plugin action's onClick a workspace whose service registry refuses", () => {
        const { ctx, store } = createFakeContext();
        const { app } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);

        const onClick = vi.fn();
        app.services.ui.actions.register({ id: "test-plugin.attack", onClick } as any);

        // What actually landed in the store is the guarded wrapper, not the plugin's own action.
        const registered = (store.registerAction.mock.calls[0] as any[])[0] as ActionDefinition;
        expect(registered.onClick).not.toBe(onClick);

        // The live workspace the app would pass at click time: its registry would hand back a real
        // FileSystem bound to the default facade.
        const liveWorkspace = Workspace.create({
            project: { resolve: (...p: string[]) => p.join("/") } as any,
            services: { get: () => "DEFAULT_FACADE_FS", getAll: () => [] } as any,
            commandLineRun: false,
        });
        registered.onClick(liveWorkspace);

        const handed = onClick.mock.calls[0][0] as Workspace;
        expect(() => handed.getContext().services.get(Services.FileSystem)).toThrow(/workspace service registry/);
        expect(() => handed.getContext().services.get(Services.FileSystem)).toThrow(/test-plugin/);
    });

    it("hands a plugin rail button's railAction a context whose service registry refuses", () => {
        const { ctx, uiService } = createFakeContext();
        const { app } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);

        const railAction = vi.fn();
        app.services.ui.panels.register({ id: "test-plugin.rail", railAction } as any);

        const registered = (uiService.panels.register.mock.calls[0] as any[])[0] as PanelDefinition;
        expect(registered.railAction).not.toBe(railAction);

        registered.railAction!({
            project: {} as any,
            services: { get: () => "DEFAULT_FACADE_FS", getAll: () => [] } as any,
        } as WorkspaceContext);

        const handed = railAction.mock.calls[0][0] as WorkspaceContext;
        expect(() => handed.services.get(Services.FileSystem)).toThrow(/workspace service registry/);
    });

    it("keeps disposing after one disposer throws", () => {
        const { ctx, uiService, panelDisposer } = createFakeContext();
        const { app, dispose } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);

        app.services.ui.panels.register({ id: "test-plugin.p1" } as any);
        // Registered after the panel, so it throws first during reversed disposal.
        uiService.keybindings.register.mockReturnValueOnce(vi.fn(() => {
            throw new Error("disposer failure");
        }) as any);
        app.services.ui.keybindings.register({ id: "test-plugin.k1" } as any);

        expect(() => dispose()).not.toThrow();
        expect(panelDisposer).toHaveBeenCalledTimes(1);
    });

    it("answers null for the active reference when the host has no active editor", () => {
        const { ctx } = createFakeContext();
        const { app } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);
        expect(app.services.references.active()).toBeNull();
        const stop = app.services.references.onActiveChange(() => undefined);
        expect(() => stop()).not.toThrow();
    });

    it("hands a quoted workspace reference to the plugin and stops on cleanup", () => {
        const { ctx } = createFakeContext();
        const { app } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);
        const reference: PluginReference = {
            kind: "line",
            name: "12 Corridor:67",
            path: "story:story-1/scene:corridor/line:12",
            storyId: "story-1",
            sceneId: "corridor",
            blockId: "block-12",
            lineNumber: 12,
            text: "The last bell rang.",
        };
        const seen: PluginReference[] = [];
        const stop = app.services.references.onQuote(item => seen.push(item));
        requestWorkspaceReferenceQuote(ctx, reference);
        expect(seen).toEqual([reference]);
        stop();
        requestWorkspaceReferenceQuote(ctx, reference);
        expect(seen).toHaveLength(1);
    });

    it("does not overwrite a widget replacement made after registration", () => {
        const { ctx } = createFakeContext();
        const { app, dispose } = createPluginApp(ctx, descriptor, {} as PluginApp["privileged"]);

        const widget = { type: "test-plugin.widget" } as unknown as PluginWidgetModule;
        const replacement = { type: "test-plugin.widget" } as unknown as UIWidgetModule;
        app.services.widgets.register(widget);
        widgetModuleRegistry.register(replacement);

        dispose();

        // The replacement (not owned by the plugin) must survive.
        expect(widgetModuleRegistry.get("test-plugin.widget")).toBe(replacement);
    });
});
