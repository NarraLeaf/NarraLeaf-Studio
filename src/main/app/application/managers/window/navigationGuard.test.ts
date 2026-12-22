import path from "path";
import { pathToFileURL } from "url";
import { describe, expect, it } from "vitest";
import { AppHost, AppProtocol } from "@shared/types/constants";
import { WindowAppType } from "@shared/types/window";
import { decideWindowNavigation } from "./navigationGuard";
import { pluginFrameHost, pluginFrameUrl } from "../protocol/pluginFrame";

const workspaceEntry = path.resolve("/Applications/NarraLeaf Studio.app/Contents/Resources/app.asar/dist/windows/workspace/index.html");

describe("decideWindowNavigation", () => {
    it("allows a window to navigate to its own file entry", () => {
        expect(decideWindowNavigation({
            url: pathToFileURL(workspaceEntry).href,
            isMainFrame: true,
            windowType: WindowAppType.Workspace,
            appEntryPath: workspaceEntry,
        })).toEqual({ allowed: true });
    });

    it("allows a window to navigate to its own app://windows entry", () => {
        expect(decideWindowNavigation({
            url: `${AppProtocol}://${AppHost.Windows}/${WindowAppType.Workspace}/index.html`,
            isMainFrame: true,
            windowType: WindowAppType.Workspace,
            appEntryPath: workspaceEntry,
        })).toEqual({ allowed: true });
    });

    it("blocks cross-window app://windows main frame navigation", () => {
        expect(decideWindowNavigation({
            url: `${AppProtocol}://${AppHost.Windows}/${WindowAppType.Launcher}/index.html`,
            isMainFrame: true,
            windowType: WindowAppType.Workspace,
            appEntryPath: workspaceEntry,
        })).toEqual({
            allowed: false,
            reason: "Main frame navigation is restricted to the window application entry",
        });
    });

    it("blocks plugin protocol URLs as main frame navigation targets", () => {
        for (const url of [
            `${AppProtocol}://${AppHost.Plugins}/acme.sample-plugin/1.0.0/main.js`,
            `${AppProtocol}://${AppHost.PluginApi}/plugin.js`,
        ]) {
            expect(decideWindowNavigation({
                url,
                isMainFrame: true,
                windowType: WindowAppType.Workspace,
                appEntryPath: workspaceEntry,
            })).toEqual({
                allowed: false,
                reason: "Main frame navigation is restricted to the window application entry",
            });
        }
    });

    it("blocks app://fs as a main frame navigation target without changing resource access semantics", () => {
        expect(decideWindowNavigation({
            url: `${AppProtocol}://${AppHost.Fs}/allocated-file-hash`,
            isMainFrame: true,
            windowType: WindowAppType.Workspace,
            appEntryPath: workspaceEntry,
        })).toEqual({
            allowed: false,
            reason: "Main frame navigation is restricted to the window application entry",
        });
    });

    it("blocks arbitrary external documents", () => {
        for (const url of [
            "https://example.com/",
            "data:text/html,<script>window.__NLS_RENDERER_INTERFACE__</script>",
            "file:///tmp/attacker.html",
        ]) {
            expect(decideWindowNavigation({
                url,
                isMainFrame: true,
                windowType: WindowAppType.Workspace,
                appEntryPath: workspaceEntry,
            })).toEqual({
                allowed: false,
                reason: "Main frame navigation is restricted to the window application entry",
            });
        }
    });

    it("allows same-document navigation", () => {
        expect(decideWindowNavigation({
            url: `${AppProtocol}://${AppHost.Windows}/${WindowAppType.Workspace}/index.html#asset-browser`,
            currentUrl: `${AppProtocol}://${AppHost.Windows}/${WindowAppType.Workspace}/index.html`,
            isMainFrame: true,
            windowType: WindowAppType.Workspace,
            appEntryPath: workspaceEntry,
        })).toEqual({ allowed: true });
    });

    it("does not let a frame go to the address of the window's own page", () => {
        const refused = { allowed: false, reason: "Subframe navigation is not allowed" };
        for (const pageUrl of [
            `${AppProtocol}://${AppHost.Windows}/${WindowAppType.Workspace}/index.html`,
            pathToFileURL(workspaceEntry).href,
        ]) {
            for (const url of [pageUrl, `${pageUrl}#again`]) {
                for (const initiatedByMainFrame of [true, false]) {
                    expect(decideWindowNavigation({
                        url,
                        // What the window passes for every frame: where its page is.
                        currentUrl: pageUrl,
                        isMainFrame: false,
                        windowType: WindowAppType.Workspace,
                        appEntryPath: workspaceEntry,
                        pluginFrame: { initiatedByMainFrame },
                    }), url).toEqual(refused);
                }
            }
        }
    });

    it("blocks subframe navigation except about:blank", () => {
        expect(decideWindowNavigation({
            url: "about:blank",
            isMainFrame: false,
            windowType: WindowAppType.Workspace,
            appEntryPath: workspaceEntry,
        })).toEqual({ allowed: true });

        expect(decideWindowNavigation({
            url: "https://example.com/",
            isMainFrame: false,
            windowType: WindowAppType.Workspace,
            appEntryPath: workspaceEntry,
        })).toEqual({
            allowed: false,
            reason: "Subframe navigation is not allowed",
        });
    });

    describe("plugin frames", () => {
        const frameUrl = pluginFrameUrl("com.example.demo");
        const subframe = (url: string, extra: Partial<Parameters<typeof decideWindowNavigation>[0]> = {}) =>
            decideWindowNavigation({
                url,
                isMainFrame: false,
                windowType: WindowAppType.Workspace,
                appEntryPath: workspaceEntry,
                pluginFrame: { initiatedByMainFrame: true },
                ...extra,
            });
        const refused = { allowed: false, reason: "Subframe navigation is not allowed" };

        it("lets the workspace page load a plugin's frame document, and the document of a view it draws in", () => {
            expect(subframe(frameUrl)).toEqual({ allowed: true });
            expect(subframe(`app://${pluginFrameHost("com.example.demo")}/view.html`)).toEqual({ allowed: true });
        });

        it("refuses a frame document nobody but the page may ask for", () => {
            // A plugin frame navigating itself, or a frame it made, to a frame document.
            expect(subframe(frameUrl, { pluginFrame: { initiatedByMainFrame: false } })).toEqual(refused);
        });

        it("refuses it in a window that hosts no plugin frames", () => {
            expect(subframe(frameUrl, { pluginFrame: undefined })).toEqual(refused);
            expect(subframe(frameUrl, { windowType: WindowAppType.DevMode })).toEqual(refused);
            expect(subframe(frameUrl, { windowType: WindowAppType.Launcher })).toEqual(refused);
        });

        it("refuses every other document on a plugin host, and every other host", () => {
            const host = pluginFrameHost("com.example.demo");
            for (const url of [
                `app://${host}/frame.js`,
                `app://${host}/view.css`,
                `app://${host}/view.html?x=1`,
                `app://${host}/frame.html?x=1`,
                `app://${host}/frame.html#x`,
                `app://${host}/`,
                "app://windows/workspace/index.html",
                "app://plugins/com.example.demo/1.0.0/main.js",
                "app://fs/C:/project/index.html",
                "https://example.com/",
                "data:text/html,<script>1</script>",
            ]) {
                expect(subframe(url), url).toEqual(refused);
            }
        });

        it("never lets a plugin frame document replace the window's own page", () => {
            expect(decideWindowNavigation({
                url: frameUrl,
                isMainFrame: true,
                windowType: WindowAppType.Workspace,
                appEntryPath: workspaceEntry,
                pluginFrame: { initiatedByMainFrame: true },
            }).allowed).toBe(false);
        });
    });
});
