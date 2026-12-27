import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginApp } from "@/plugin";
import { createRealmEndpoint, type RealmEndpoint, type RealmPort } from "./endpoint";
import { loadFramedPlugin } from "./framedPlugin";
import { translate } from "@/lib/i18n";
import { CODE_FRAMES_ATTRIBUTE, returnFocusFromUnseenFrames } from "./frameFocus";
import { REALM_LOG_LINES_AT_ONCE } from "./pace";
import { REALM_HANDSHAKE, REALM_HELLO, REALM_LOAD, REALM_SETUP, REALM_UNLOAD } from "./protocol";
import { createRealmPluginApp } from "./realmApp";

// What it does is its own test's (`frameFocus.test.ts`); here, that it is set going.
vi.mock("./frameFocus", async original => ({
    ...(await original<typeof import("./frameFocus")>()),
    returnFocusFromUnseenFrames: vi.fn(),
}));

const FRAME_URL = "app://pf-0123456789abcdef0123456789abcdef/frame.html";
const ENTRY_URL = "app://plugins/com.example.demo/1.0.0/main.js?nlsLoad=1";

/** The least of Studio's `app` a load touches: an identity, a mirror, and somewhere to register. */
function hostApp() {
    const actionCleanup = vi.fn();
    const app = {
        plugin: { id: "com.example.demo", version: "1.0.0" },
        manifest: { id: "com.example.demo" },
        privileged: {},
        services: {
            assets: { getMap: () => ({}) },
            workspace: { frozen: false, freezeReason: null, onFreezeChange: () => () => undefined },
            i18n: { locale: "en", onLocaleChange: () => () => undefined },
            references: {
                list: async () => [],
                active: () => null,
                onActiveChange: () => () => undefined,
                onQuote: () => () => undefined,
            },
            story: { listStories: () => [] },
            interface: { listSurfaces: () => [], listGlobalFns: () => [] },
            localization: { listKeys: () => [] },
            widgets: { list: () => [] },
            ui: { actions: { register: vi.fn(() => actionCleanup) } },
        },
    };
    return { app: app as unknown as PluginApp, actionCleanup };
}

type Posted = { message: unknown; targetOrigin: string; transfer: unknown[] };

/**
 * A stand-in for the page's document and for what happens inside the frame once it has loaded.
 * `inFrame` plays the frame script: it is handed the port the page posted and serves load/unload.
 */
function fakeDocument(inFrame: (port: RealmPort, record: { unloaded: boolean; entry?: string }) => RealmEndpoint | null) {
    const elements = new Map<string, FakeElement>();
    const posted: Posted[] = [];
    const record: { unloaded: boolean; entry?: string } = { unloaded: false };
    const frameEndpoints: RealmEndpoint[] = [];

    class FakeElement {
        id = "";
        tabIndex = 0;
        src = "";
        style = { cssText: "" };
        children: FakeElement[] = [];
        parent: FakeElement | null = null;
        attributes: Record<string, string> = {};
        listeners: Record<string, Array<() => void>> = {};
        contentWindow = {
            postMessage: (message: unknown, targetOrigin: string, transfer: unknown[]) => {
                posted.push({ message, targetOrigin, transfer });
                const endpoint = inFrame(transfer[0] as RealmPort, record);
                if (endpoint) {
                    frameEndpoints.push(endpoint);
                }
            },
        };

        constructor(readonly tagName: string) {}

        setAttribute(name: string, value: string): void {
            this.attributes[name] = value;
        }

        addEventListener(type: string, listener: () => void): void {
            (this.listeners[type] ??= []).push(listener);
        }

        appendChild(child: FakeElement): void {
            child.parent = this;
            this.children.push(child);
            if (child.id) {
                elements.set(child.id, child);
            }
            if (child.tagName === "iframe") {
                // The document arrives a moment after the frame is attached, as it does for real.
                queueMicrotask(() => child.listeners.load?.forEach(listener => listener()));
            }
        }

        remove(): void {
            if (this.parent) {
                this.parent.children = this.parent.children.filter(child => child !== this);
                this.parent = null;
            }
        }
    }

    const body = new FakeElement("body");
    const doc = {
        body,
        createElement: (tag: string) => new FakeElement(tag),
        getElementById: (id: string) => elements.get(id) ?? null,
    };
    const frames = () => (elements.get("nls-plugin-frames")?.children ?? []).filter(child => child.tagName === "iframe");
    return {
        doc: doc as unknown as Document,
        posted,
        record,
        frames,
        closeFrameEndpoints: () => frameEndpoints.forEach(endpoint => endpoint.close()),
    };
}

/** The frame script's part, with the plugin's `setup` supplied by the test. */
function frameScript(setup: (app: PluginApp) => unknown) {
    return (port: RealmPort, record: { unloaded: boolean; entry?: string }): RealmEndpoint => {
        const endpoint = createRealmEndpoint(port, { label: "frame" });
        const ready = createRealmPluginApp(endpoint);
        let cleanup: unknown;
        endpoint.expose({
            [REALM_HELLO]: () => true,
            [REALM_LOAD]: (entryUrl: string) => {
                record.entry = entryUrl;
            },
            [REALM_SETUP]: async () => {
                const { app, settled } = await ready;
                cleanup = await setup(app);
                await settled();
            },
            [REALM_UNLOAD]: async () => {
                record.unloaded = true;
                if (typeof cleanup === "function") {
                    await (cleanup as () => unknown)();
                }
            },
        });
        return endpoint;
    };
}

const cleanups: Array<() => void> = [];

/** Let whatever is on its way through the message ports arrive. */
async function settlePorts(): Promise<void> {
    for (let turn = 0; turn < 20; turn += 1) {
        await new Promise<void>(resolve => {
            const channel = new MessageChannel();
            channel.port2.onmessage = () => {
                channel.port1.close();
                resolve();
            };
            channel.port1.postMessage(0);
        });
    }
}

afterEach(() => {
    cleanups.splice(0).forEach(run => run());
});

describe("running a plugin in a frame of its own", () => {
    it("creates a sandboxed, hidden frame on the plugin's origin and hands it the channel there only", async () => {
        const { app } = hostApp();
        const fake = fakeDocument(frameScript(() => undefined));
        cleanups.push(fake.closeFrameEndpoints);

        const framed = await loadFramedPlugin({ app, frameUrl: FRAME_URL, entryUrl: ENTRY_URL, testProtocolVersion: 2, document: fake.doc });
        cleanups.push(() => void framed.dispose());

        const [frame] = fake.frames();
        expect(frame.src).toBe(FRAME_URL);
        // Scripts, on its own origin, and nothing else: no top navigation, popups, forms or modals.
        expect(frame.attributes.sandbox).toBe("allow-scripts allow-same-origin");
        // Handed nothing the page could hand it - the keyboard's focus at will, for one. A frame
        // of another origin has none of that unless its `allow` gives it.
        expect(frame.attributes).not.toHaveProperty("allow");
        expect(frame.attributes["aria-hidden"]).toBe("true");
        expect(frame.tabIndex).toBe(-1);

        expect(fake.posted).toHaveLength(1);
        expect(fake.posted[0].message).toEqual({ type: REALM_HANDSHAKE });
        // Never "*": the port must not land in a document that is not the plugin's own frame.
        expect(fake.posted[0].targetOrigin).toBe("app://pf-0123456789abcdef0123456789abcdef");
        expect(fake.posted[0].transfer).toHaveLength(1);
        expect(fake.record.entry).toBe(ENTRY_URL);
    });

    it("keeps the frame where the browser goes on drawing it, out of the author's sight, pointer and focus", async () => {
        const { app } = hostApp();
        const fake = fakeDocument(frameScript(() => undefined));
        cleanups.push(fake.closeFrameEndpoints);
        const framed = await loadFramedPlugin({ app, frameUrl: FRAME_URL, entryUrl: ENTRY_URL, testProtocolVersion: 2, document: fake.doc });
        cleanups.push(() => void framed.dispose());

        const [frame] = fake.frames();
        const container = frame.parent!;
        for (const { style } of [container, frame]) {
            // Hidden or of no size, it is drawn no frames: a plugin's `requestAnimationFrame`, which
            // is this window's, is then never called back.
            expect(style.cssText).toMatch(/width:1px;height:1px/);
            expect(style.cssText).not.toMatch(/visibility:hidden|display:none/);
        }
        expect(container.style.cssText).toMatch(/opacity:0/);
        expect(container.style.cssText).toMatch(/pointer-events:none/);
        expect(container.attributes).toHaveProperty("inert");
        // How the page knows a frame that holds focus is one nobody can see...
        expect(container.attributes).toHaveProperty(CODE_FRAMES_ATTRIBUTE);
        // ...and it is watching for that from the moment there is such a frame.
        expect(vi.mocked(returnFocusFromUnseenFrames).mock.calls.filter(([doc]) => doc === fake.doc)).toHaveLength(1);
    });

    it("says so, once, in a window that does not hold a frame's script back from taking focus", async () => {
        const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
        cleanups.push(() => said.mockRestore());
        const load = async (features: string[], letsAnyFrame = false) => {
            const { app } = hostApp();
            const fake = fakeDocument(frameScript(() => undefined));
            cleanups.push(fake.closeFrameEndpoints);
            // As Chromium answers: of the plugin's origin, with nothing said in the frame's `allow`.
            const allowsFeature = (_feature: string, origin?: string) => letsAnyFrame || origin !== "app://pf-0123456789abcdef0123456789abcdef";
            const doc = Object.assign(fake.doc, { featurePolicy: { features: () => features, allowsFeature } });
            for (let plugin = 0; plugin < 2; plugin += 1) {
                const framed = await loadFramedPlugin({ app, frameUrl: FRAME_URL, entryUrl: ENTRY_URL, testProtocolVersion: 2, document: doc });
                cleanups.push(() => void framed.dispose());
            }
        };
        await load(["fullscreen", "focus-without-user-activation"]);
        expect(said).not.toHaveBeenCalled();
        // The feature is one Chromium ships switched off; a window started without it, or an
        // Electron that dropped it, runs plugins as before - and is not quiet about it.
        await load(["fullscreen"]);
        expect(said).toHaveBeenCalledTimes(1);
        expect(String(said.mock.calls[0]![0])).toContain("focus");
        // Nor about a Chromium that has the feature and lets a frame of any origin do as it likes.
        await load(["fullscreen", "focus-without-user-activation"], true);
        expect(said).toHaveBeenCalledTimes(2);
    });

    it("writes a few lines to the console for a plugin that is turned away over and over, and says how many it left out", async () => {
        const { app } = hostApp();
        let frameEnd: RealmEndpoint | undefined;
        const script = frameScript(() => undefined);
        const fake = fakeDocument((port, record) => (frameEnd = script(port, record)));
        cleanups.push(fake.closeFrameEndpoints);
        const lines: string[] = [];
        const framed = await loadFramedPlugin({
            app,
            frameUrl: FRAME_URL,
            entryUrl: ENTRY_URL,
            testProtocolVersion: 2,
            document: fake.doc,
            log: (level, message) => void lines.push(`${level}: ${message}`),
        });
        expect(lines).toEqual([]);

        // Each of these is something Studio does not do, and says so.
        for (let turn = 0; turn < REALM_LOG_LINES_AT_ONCE + 400; turn += 1) {
            frameEnd!.send("no.such.thing", turn);
        }
        await settlePorts();
        expect(lines).toHaveLength(REALM_LOG_LINES_AT_ONCE);
        expect(lines[0]).toMatch(/^warning: \[plugin:com\.example\.demo\] no\.such\.thing: /);

        // What was not written is owned up to, at the latest when the plugin goes.
        await framed.dispose();
        expect(lines).toHaveLength(REALM_LOG_LINES_AT_ONCE + 1);
        expect(lines.at(-1)).toBe("warning: [plugin:com.example.demo] 400 more lines were left out: a plugin writes a few lines to the console at a time");
    });

    it("unloads by running the plugin's cleanup, taking back its registrations and removing the frame", async () => {
        const { app, actionCleanup } = hostApp();
        const pluginCleanup = vi.fn();
        const fake = fakeDocument(frameScript(realmApp => {
            realmApp.services.ui.actions.register({ id: "com.example.demo.a", onClick: () => undefined } as never);
            return pluginCleanup;
        }));
        cleanups.push(fake.closeFrameEndpoints);

        const framed = await loadFramedPlugin({ app, frameUrl: FRAME_URL, entryUrl: ENTRY_URL, testProtocolVersion: 2, document: fake.doc });
        expect(fake.frames()).toHaveLength(1);
        expect(actionCleanup).not.toHaveBeenCalled();

        await framed.dispose();
        expect(pluginCleanup).toHaveBeenCalledTimes(1);
        expect(actionCleanup).toHaveBeenCalledTimes(1);
        expect(fake.frames()).toHaveLength(0);

        await framed.dispose();
        expect(pluginCleanup).toHaveBeenCalledTimes(1);
    });

    it("fails the load with the plugin's own reason, and leaves no frame or registration behind", async () => {
        const { app, actionCleanup } = hostApp();
        const fake = fakeDocument(frameScript(realmApp => {
            realmApp.services.ui.actions.register({ id: "com.example.demo.a", onClick: () => undefined } as never);
            // Refused where it is called: nothing in Studio's page can draw a widget for a plugin.
            realmApp.services.widgets.register({} as never);
        }));
        cleanups.push(fake.closeFrameEndpoints);

        await expect(loadFramedPlugin({ app, frameUrl: FRAME_URL, entryUrl: ENTRY_URL, testProtocolVersion: 2, document: fake.doc }))
            .rejects.toThrow(/app\.services\.widgets\.register/);
        expect(fake.frames()).toHaveLength(0);
        await vi.waitFor(() => expect(actionCleanup).toHaveBeenCalledTimes(1));
    });

    it("gives up soon on a frame whose script never answers, saying it is Studio's part that did not start", async () => {
        vi.useFakeTimers();
        try {
            const { app } = hostApp();
            // The document loads without its script: the script is a file of its own, and missing.
            const fake = fakeDocument(() => null);
            const load = loadFramedPlugin({ app, frameUrl: FRAME_URL, entryUrl: ENTRY_URL, testProtocolVersion: 2, document: fake.doc });
            const outcome = expect(load).rejects.toThrow(translate("plugins.workspace.error.frameNotStarted"));
            await vi.advanceTimersByTimeAsync(11_000);
            await outcome;
            expect(fake.frames()).toHaveLength(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it("gives up on an entry that never finishes loading, in the editor's language", async () => {
        vi.useFakeTimers();
        try {
            const { app } = hostApp();
            const fake = fakeDocument(port => {
                const endpoint = createRealmEndpoint(port, { label: "frame" });
                endpoint.expose({ [REALM_HELLO]: () => true, [REALM_LOAD]: () => new Promise(() => undefined) });
                return endpoint;
            });
            cleanups.push(fake.closeFrameEndpoints);
            const load = loadFramedPlugin({ app, frameUrl: FRAME_URL, entryUrl: ENTRY_URL, testProtocolVersion: 2, document: fake.doc });
            const outcome = expect(load).rejects.toThrow(translate("plugins.workspace.error.entryNotLoaded"));
            // Ports deliver on real turns of the event loop, which fake timers do not take.
            await settlePorts();
            await vi.advanceTimersByTimeAsync(31_000);
            await outcome;
        } finally {
            vi.useRealTimers();
        }
    });

    it("goes on without a plugin whose setup is waiting for the author, and says how it ended when it has", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
            const { app } = hostApp();
            let answer: () => void = () => undefined;
            const prompted = new Promise<void>(resolve => {
                answer = resolve;
            });
            const fake = fakeDocument(frameScript(async realmApp => {
                await prompted;
                realmApp.services.ui.actions.register({ id: "com.example.demo.a", onClick: () => undefined } as never);
            }));
            cleanups.push(fake.closeFrameEndpoints);
            const load = loadFramedPlugin({ app, frameUrl: FRAME_URL, entryUrl: ENTRY_URL, testProtocolVersion: 2, document: fake.doc });
            await settlePorts();
            await vi.advanceTimersByTimeAsync(60_000);
            const framed = await load;
            cleanups.push(() => void framed.dispose());
            expect(fake.frames()).toHaveLength(1);
            expect(framed.starting).toBeInstanceOf(Promise);

            answer();
            await framed.starting;
            expect(app.services.ui.actions.register).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it("follows the project's assets from before the plugin's code runs, until it is unloaded", async () => {
        const { app } = hostApp();
        let changed: (() => void) | undefined;
        const stop = vi.fn();
        let catalogue: Record<string, Record<string, unknown>> = {};
        (app.services.assets as { getMap: unknown }).getMap = () => catalogue;
        let seen: unknown;
        const fake = fakeDocument(frameScript(async realmApp => {
            // Imported while setup is still waiting for something.
            catalogue = { image: { a1: { id: "a1", type: "image" } } };
            changed!();
            await vi.waitFor(() => expect(realmApp.services.assets.get("image" as never, "a1")).toBeDefined());
            seen = realmApp.services.assets.get("image" as never, "a1");
        }));
        cleanups.push(fake.closeFrameEndpoints);
        const framed = await loadFramedPlugin({
            app,
            frameUrl: FRAME_URL,
            entryUrl: ENTRY_URL,
            testProtocolVersion: 2,
            document: fake.doc,
            followAssets: listener => {
                changed = listener;
                return stop;
            },
        });
        expect(seen).toEqual({ id: "a1", type: "image" });
        expect(stop).not.toHaveBeenCalled();
        await framed.dispose();
        expect(stop).toHaveBeenCalledTimes(1);
    });
});
