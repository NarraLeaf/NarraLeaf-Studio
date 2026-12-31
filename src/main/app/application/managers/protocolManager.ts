import { protocol } from "electron";
import { FileSystemHandler, FileSystemHashHandler } from "./protocol/fileSystemHandler";
import { PluginApiHandler, PluginEntryHandler } from "./protocol/pluginHandler";
import { PluginFrameHandler } from "./protocol/pluginFrame";
import { createProjectCodePolicy } from "./protocol/projectCodePolicy";
import { APP_SCHEME_PRIVILEGES, ProtocolHandler, ProtocolManager as IProtocolManager } from "./protocol/types";
import { App } from "@/app/app";
import { AppHost, AppProtocol } from "@shared/types/constants";
import { FALLBACK_FONT_PATH } from "@shared/types/typography";
import path from "path";
import { pathToFileURL } from "url";
import { resolveWindowIcon } from "@shared/constants/windowIcon";
import { ML_ROUTE_PREFIX, resolveMlAsset } from "./protocol/mlAssets";
import { BaseApp } from "../baseApp";

export class ProtocolManager implements IProtocolManager {
    private handlers: ProtocolHandler[] = [];
    private initialized: boolean = false;

    constructor(private app: BaseApp) { }

    public initialize(): void {
        if (this.initialized) {
            return;
        }
        this.initialized = true;

        this.setupFileSystemHandlers();
        this.setupProtocolHandler();
        this.app.events.once(App.Events.Ready, () => {
            this.startHandling();
        });
    }

    private startHandling(): void {
        // Setup protocol handler
        protocol.handle(AppProtocol, async (request) => {
            // Debug level: this fires for every asset fetch, which is hot-path
            // noise once the engine starts streaming scene assets.
            this.app.logger.debug("[Host] Requesting URL caught", request.url);

            const url = new URL(request.url);
            const handler = this.getHandler(url);

            if (!handler) {
                this.app.logger.warn("[Host] 404 No handler found for URL", request.url);
                return new Response(null, {
                    status: 404,
                    headers: new Headers()
                });
            }

            try {
                const response = await handler.handle(request);
                // Handle response data
                let body: BodyInit | null = null;

                if (response.data) {
                    if (response.data instanceof Buffer) {
                        body = new Uint8Array(response.data);
                    } else if (typeof response.data === 'string') {
                        body = response.data;
                    } else if (response.data instanceof ReadableStream) {
                        body = response.data;
                    }
                }

                // Convert headers to Headers object
                const headers = new Headers();
                if (response.headers) {
                    Object.entries(response.headers).forEach(([key, value]) => {
                        if (Array.isArray(value)) {
                            value.forEach(v => headers.append(key, v));
                        } else {
                            headers.set(key, value);
                        }
                    });
                }

                return new Response(body, {
                    status: response.statusCode,
                    headers
                });
            } catch (error) {
                this.app.logger.error("[Host] Error handling request:", error);
                return new Response(null, {
                    status: 500,
                    headers: new Headers()
                });
            }
        });
    }

    private setupFileSystemHandlers(): void {
        // Public assets handler
        const publicHandler = new FileSystemHandler(
            AppProtocol,
            APP_SCHEME_PRIVILEGES,
            () => this.app.getPublicDir(),
            AppHost.Public
        );
        publicHandler.addRule({
            include: (requested) => {
                const url = new URL(requested);
                return url.protocol === AppProtocol + ":" && url.hostname === AppHost.Public;
            },
            handler: (requested) => ({
                path: publicHandler.formatFileUrl(requested),
                noCache: false,
            })
        });
        this.registerHandler(publicHandler);

        // An app icon, addressed by id: `app://app-icon/<id>`. The Settings row previews each choice
        // through it; the interface's own logo is the leaf in the public assets and never asks.
        //
        // Its own host rather than a rule on the public assets above, because it serves out of
        // `resources/` and answers from a registry rather than from a directory listing: the rule
        // never joins the requested path onto a base dir, so the only files reachable through this
        // route are the ones `WINDOW_ICONS` declares. An id nobody declares resolves to the
        // shipped mark, which is why a stale preference shows the default and not a broken image.
        //
        // Always the Windows tile, whatever the platform: the preview is 16px beside a label, where
        // the Apple grid's inset would draw the icon a fifth smaller than its slot.
        const appIconHandler = new FileSystemHandler(
            AppProtocol,
            APP_SCHEME_PRIVILEGES,
            () => this.app.getResourcesDir(),
            AppHost.AppIcon
        );
        appIconHandler.addRule({
            include: (requested) => {
                const url = new URL(requested);
                return url.protocol === AppProtocol + ":" && url.hostname === AppHost.AppIcon;
            },
            handler: (requested) => {
                const id = decodeURIComponent(new URL(requested).pathname.replace(/^\/+/, ""));
                return {
                    path: pathToFileURL(this.app.resolveResource(resolveWindowIcon(id).ico)).toString(),
                    noCache: false,
                };
            }
        });
        this.registerHandler(appIconHandler);

        // Window assets handler
        const windowsHandler = new FileSystemHandler(
            AppProtocol,
            APP_SCHEME_PRIVILEGES,
            () => path.resolve(this.app.getDistDir(), "windows"),
            AppHost.Windows,
            this.app.isDevMode()
        );
        windowsHandler.addRule({
            include: requested => new URL(requested).pathname === `/${FALLBACK_FONT_PATH}`,
            handler: () => ({
                path: pathToFileURL(this.app.resolveResource(FALLBACK_FONT_PATH)).toString(),
                noCache: false,
            }),
        });
        // The head detector's model and runtime, ahead of the bundle rule below - which would
        // otherwise look for them in dist/windows. See mlAssets.ts.
        windowsHandler.addRule({
            include: (requested) => {
                const url = new URL(requested);
                return url.protocol === AppProtocol + ":" && url.hostname === AppHost.Windows
                    && url.pathname.startsWith(ML_ROUTE_PREFIX);
            },
            handler: (requested) => {
                const file = resolveMlAsset(new URL(requested).pathname, {
                    resourcesDir: this.app.getResourcesDir(),
                    appPath: this.app.getAppPath(),
                    packaged: this.app.isPackaged(),
                });
                // A name outside the table maps to a path that does not exist, which the handler
                // answers with a 404 - never to a file joined from the request.
                return {
                    path: pathToFileURL(file ?? path.join(this.app.getResourcesDir(), "ml", ".not-served")).toString(),
                    noCache: false,
                };
            }
        });
        windowsHandler.addRule({
            include: (requested) => {
                const url = new URL(requested);
                return url.protocol === AppProtocol + ":" && url.hostname === AppHost.Windows;
            },
            handler: (requested) => ({
                path: windowsHandler.formatFileUrl(requested),
                noCache: false,
            })
        });
        this.registerHandler(windowsHandler);

        // File system hash handler for app://fs/{hash} requests
        const fsHashHandler = new FileSystemHashHandler(
            AppProtocol,
            APP_SCHEME_PRIVILEGES,
            this.app.storageManager,
            createProjectCodePolicy(this.app),
        );
        this.registerHandler(fsHashHandler);

        const pluginEntryHandler = new PluginEntryHandler(
            AppProtocol,
            APP_SCHEME_PRIVILEGES,
            this.app.pluginManager
        );
        this.registerHandler(pluginEntryHandler);

        this.registerHandler(new PluginApiHandler());

        // The frame a third-party plugin's Studio entry runs in. Its script is Studio's own, built
        // beside the windows rather than under them: nothing a frame may load lives in `windows/`.
        this.registerHandler(new PluginFrameHandler(
            AppProtocol,
            APP_SCHEME_PRIVILEGES,
            this.app.pluginManager,
            () => path.resolve(this.app.getDistDir(), "plugin-frame", "index.js"),
            () => path.resolve(this.app.getDistDir(), "windows", "workspace", "index.css"),
        ));
    }

    private setupProtocolHandler(): void {
        // Register all schemes
        const schemes = this.handlers.map(handler => ({
            scheme: handler.scheme,
            privileges: handler.privileges
        }));
        protocol.registerSchemesAsPrivileged(schemes);
    }

    public registerHandler(handler: ProtocolHandler): void {
        this.handlers.push(handler);
    }

    public unregisterHandler(scheme: string): void {
        this.handlers = this.handlers.filter(h => h.scheme !== scheme);
    }

    public getHandler(url: URL): ProtocolHandler | undefined {
        return this.handlers.find(handler => handler.canHandle(url));
    }
} 
