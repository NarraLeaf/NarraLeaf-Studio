import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginApp } from "@/plugin";
import { createRealmEndpoint, type RealmEndpoint, type RealmPort } from "./endpoint";
import { createPluginRealmHost, type PluginRealmHost } from "./host";
import { REALM_REFUSALS } from "./protocol";
import { createRealmPluginApp } from "./realmApp";

/**
 * A stand-in for the `app` Studio builds for a plugin in its own page. Each registration answers
 * with a spy cleanup and remembers what it was given, so a test can call it the way Studio would.
 */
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
    const assets = { image: { a1: { id: "a1", type: "image", name: "bg.png" } } };
    const fetched: unknown[] = [];
    const frameSubscription = { cancel: vi.fn() };
    const frameHandlers: Array<(frame: unknown) => void> = [];
    const notifications = { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() };
    const stat = vi.fn(async (path: string) => ({ path, size: 3 }));
    const registeredNodes: unknown[] = [];
    let selectProvider: (() => unknown[]) | undefined;
    const notifySelectChanged = vi.fn();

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
                tools: { onApproval: () => ({ cancel: vi.fn() }) },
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
            textEditor: { registerLanguage: take("language"), registerAction: take("textAction") },
            ui: {
                actions: { register: take("action"), registerMany: take("actions"), registerGroup: take("group") },
                keybindings: { register: take("keybinding"), registerMany: take("keybindings") },
                notifications,
                editors: { close: vi.fn() },
            },
            widgets: { list: () => [{ type: "core.button" }] },
            inlineTextEffects: { register: take("effect"), registerMany: take("effects") },
            interface: { listSurfaces: () => [{ id: "s1", name: "Title" }], listGlobalFns: () => [] },
            localization: { listKeys: () => [], registerWords: take("words") },
            story: {
                listStories: () => [{ id: "st1", name: "Main" }],
                listScenes: vi.fn(async () => [{ id: "sc1" }]),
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
        fetched,
        taken,
        cleanups,
        notifications,
        stat,
        frameHandlers,
        frameSubscription,
        registeredNodes,
        notifySelectChanged,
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
        followers: () => freezeListeners.size + localeListeners.size,
    };
}

const open: RealmEndpoint[] = [];
const hosts: PluginRealmHost[] = [];

async function connect() {
    const fake = fakeHostApp();
    const channel = new MessageChannel();
    const hostErrors: string[] = [];
    const hostEndpoint = createRealmEndpoint(channel.port1 as unknown as RealmPort, {
        label: "host",
        onError: (what, error) => hostErrors.push(`${what}: ${error.message}`),
    });
    const realmEndpoint = createRealmEndpoint(channel.port2 as unknown as RealmPort, { label: "realm" });
    open.push(hostEndpoint, realmEndpoint);
    const logs: string[] = [];
    const host = createPluginRealmHost(fake.app, hostEndpoint, {
        testProtocolVersion: 7,
        log: (level, message) => logs.push(`${level} ${message}`),
    });
    hosts.push(host);
    const { app, settled } = await createRealmPluginApp(realmEndpoint);
    return { fake, host, hostEndpoint, realmEndpoint, app, settled, logs, hostErrors };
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
        expect(app.services.tests.protocolVersion).toBe(7);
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

    it("hands the frame the enums its copy of the plugin module exports", async () => {
        const { realmEndpoint } = await connect();
        const init = await realmEndpoint.call<{ constants: Record<string, Record<string, string>> }>("init");
        expect(init.constants.PanelPosition).toEqual({ Left: "left", Right: "right", Bottom: "bottom" });
        expect(init.constants.AssetSource).toEqual({ Local: "local", Remote: "remote" });
        expect(init.constants.AssetType.Image).toBe("image");
    });

    it("registers an action without handing the plugin the workspace", async () => {
        const { app, fake, settled } = await connect();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const seen: unknown[] = [];
        const dispose = app.services.ui.actions.register({
            id: "com.example.demo.run",
            label: "Run",
            icon: { $$typeof: Symbol.for("react.transitional.element") } as never,
            when: () => true,
            onClick: workspace => void seen.push(workspace),
        });
        await settled();
        const registered = fake.taken.action[0] as { id: string; label: string; icon?: unknown; when?: unknown; onClick: (w: unknown) => void };
        expect(registered.id).toBe("com.example.demo.run");
        expect(registered.label).toBe("Run");
        expect(registered.icon).toBeUndefined();
        expect(registered.when).toBeUndefined();
        // Dropped out loud, once each, so the plugin's author can see why the icon is missing.
        expect(warn.mock.calls.map(call => String(call[0]))).toEqual([
            expect.stringMatching(/icon is not drawn/),
            expect.stringMatching(/`when` is not asked/),
        ]);

        const liveWorkspace = { getContext: () => ({ services: "LIVE" }) };
        registered.onClick(liveWorkspace);
        await vi.waitFor(() => expect(seen).toHaveLength(1));
        expect(seen[0]).not.toBe(liveWorkspace);
        expect(() => (seen[0] as { getContext(): unknown }).getContext()).toThrow(/runs in a frame of its own/);

        expect(fake.cleanups[0]).not.toHaveBeenCalled();
        void dispose();
        await vi.waitFor(() => expect(fake.cleanups[0]).toHaveBeenCalledTimes(1));
    });

    it("refuses contributions that would run inside Studio's page, saying why", async () => {
        const { app } = await connect();
        expect(() => app.services.ui.panels.register({} as never)).toThrow(REALM_REFUSALS.panels);
        expect(() => app.services.ui.editors.open({} as never)).toThrow(REALM_REFUSALS.editors);
        expect(() => app.services.widgets.register({} as never)).toThrow(REALM_REFUSALS.widgets);
        expect(() => app.services.textEditor.registerPreview({} as never)).toThrow(REALM_REFUSALS.textPreview);
        expect(() => app.services.story.actions.register({} as never)).toThrow(REALM_REFUSALS.storyActions);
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
        let words = [{ key: "k1", text: "One" }];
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
        expect(source.list()).toEqual([{ key: "k1", text: "One" }]);
        const hostListener = vi.fn();
        source.subscribe(hostListener);

        words = [{ key: "k1", text: "One" }, { key: "k2", text: "Two" }];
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

    it("passes a text editor action the text, and writes back only what the plugin set", async () => {
        const { app, fake, settled } = await connect();
        app.services.textEditor.registerAction({
            id: "com.example.demo.upper",
            label: "Upper",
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
        await settled();
        expect(fake.followers()).toBe(2);
        host.dispose();
        for (const cleanup of fake.cleanups) {
            expect(cleanup).toHaveBeenCalledTimes(1);
        }
        expect(fake.followers()).toBe(0);
    });
});
