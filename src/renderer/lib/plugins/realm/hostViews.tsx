/**
 * Studio's end of a plugin's views: what stands in Studio's page where a framed plugin's panel,
 * editor tab or text preview goes.
 *
 * The plugin's component is not here and cannot be - it lives in the plugin's frame. What Studio
 * renders in its place is a frame of its own making: on the plugin's origin, sandboxed without
 * `allow-scripts`, loading a document Studio serves that contains no script and may load none
 * (`pluginFrame.ts` in the main process). Once that document has loaded, the plugin's frame is
 * told the frame's name and renders the component into it. Nothing the plugin draws can leave the
 * rectangle the frame was given, be read by Studio's page, or read Studio's page.
 *
 * The frame sits in the layout like any other element, so it scrolls, hides and is covered by
 * Studio's dialogs and menus exactly as the panel around it is. The price is that moving it in the
 * DOM loads it afresh; when that happens the component is mounted again, in the new document.
 */

import React from "react";
import { Puzzle } from "lucide-react";
import { WorkspacePanelErrorBoundary } from "@/apps/workspace/components/WorkspacePanelErrorBoundary";
import type { RealmEndpoint, RealmMethod } from "./endpoint";
import {
    REALM_ICON_MAX_LENGTH,
    REALM_NOTIFICATION_MAX_LENGTH,
    REALM_VIEW_APPEARANCE,
    REALM_VIEW_FAILED,
    REALM_VIEW_MOUNT,
    REALM_VIEW_PRESSED,
    REALM_VIEW_UNMOUNT,
    REALM_VIEW_UPDATE,
    type RealmComponentRef,
    type RealmViewAppearance,
    type RealmViewMount,
} from "./protocol";

/** Whatever props Studio gives the panel, tab or preview; they are passed to the plugin as they are. */
type ViewComponent = React.FunctionComponent<object>;

export type PluginViewHost = {
    /**
     * The component Studio registers in place of the plugin's. The same one for the same number
     * and label, so React keeps a view alive across the renders around it.
     */
    component(ref: unknown, label: string): ViewComponent;
    /** The icon a plugin sent, drawn in the colour of the text around it; nothing if it sent none. */
    icon(raw: unknown): React.ReactNode;
    /** What a panel shows on the rail when its plugin gave it no icon that could be drawn. */
    fallbackIcon(): React.ReactNode;
    methods: Record<string, RealmMethod>;
    dispose(): void;
};

type ViewController = {
    readonly viewUrl: string;
    readonly disposed: boolean;
    attach(frame: HTMLIFrameElement, fail: (message: string) => void): number;
    loaded(view: number, frameName: string, component: RealmComponentRef, props: Record<string, unknown>): void;
    update(view: number, props: Record<string, unknown>): void;
    detach(view: number): void;
};

function readAppearance(doc: Document): RealmViewAppearance {
    const root = doc.documentElement;
    return { className: root.className, style: root.style.cssText, lang: root.lang };
}

/** Props are plain data by the time they reach a view, so their text is their identity. */
function fingerprint(value: unknown): string {
    try {
        return JSON.stringify(value) ?? "";
    } catch {
        return String(Math.random());
    }
}

let nextFrameName = 1;

type FramedPluginViewProps = {
    controller: ViewController;
    component: RealmComponentRef;
    title: string;
    viewProps: Record<string, unknown>;
};

function FramedPluginView({ controller, component, title, viewProps }: FramedPluginViewProps) {
    const frameRef = React.useRef<HTMLIFrameElement | null>(null);
    const viewRef = React.useRef<number | null>(null);
    const mountedRef = React.useRef(false);
    const propsRef = React.useRef(viewProps);
    propsRef.current = viewProps;
    const [failure, setFailure] = React.useState<string | null>(null);
    // How the plugin's frame finds this one among its siblings. Not a secret: a frame of another
    // origin can read neither the name nor anything behind it.
    const name = React.useMemo(() => `nls-plugin-view-${nextFrameName++}-${Math.random().toString(36).slice(2)}`, []);

    React.useLayoutEffect(() => {
        const frame = frameRef.current;
        if (!frame || controller.disposed) {
            return undefined;
        }
        const view = controller.attach(frame, setFailure);
        viewRef.current = view;
        // Every load, not only the first: a frame that React moved in the document loads again,
        // and the plugin has to render into the new document.
        const onLoad = (): void => {
            mountedRef.current = true;
            controller.loaded(view, name, component, propsRef.current);
        };
        frame.addEventListener("load", onLoad);
        // Set here, after the listener, so the load cannot be missed.
        frame.src = controller.viewUrl;
        return () => {
            frame.removeEventListener("load", onLoad);
            mountedRef.current = false;
            viewRef.current = null;
            controller.detach(view);
        };
    }, [controller, component, name]);

    const print = fingerprint(viewProps);
    React.useEffect(() => {
        if (viewRef.current !== null && mountedRef.current) {
            controller.update(viewRef.current, propsRef.current);
        }
    }, [controller, print]);

    if (failure !== null) {
        // Handed to the boundary around this view, which shows what Studio shows for a panel of
        // its own that failed and offers to try again.
        throw new Error(failure);
    }
    return (
        <iframe
            ref={frameRef}
            name={name}
            title={title}
            // No `allow-scripts`: this document runs nothing. `allow-same-origin` is what puts it
            // on the plugin's origin, where the plugin's own frame can reach it and nobody else.
            sandbox="allow-same-origin"
            className="block h-full w-full border-0"
        />
    );
}

function PluginIcon({ svg }: { svg: string }) {
    // As a mask, so the icon takes the colour of the text around it the way Studio's own icons
    // do - and as an image, which neither runs script nor loads anything, rather than as markup
    // in Studio's page.
    const image = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
    return (
        <span
            aria-hidden="true"
            className="inline-block h-4 w-4 shrink-0"
            style={{
                backgroundColor: "currentColor",
                maskImage: image,
                WebkitMaskImage: image,
                maskRepeat: "no-repeat",
                WebkitMaskRepeat: "no-repeat",
                maskPosition: "center",
                WebkitMaskPosition: "center",
                maskSize: "contain",
                WebkitMaskSize: "contain",
            }}
        />
    );
}

export function createPluginViewHost(endpoint: RealmEndpoint, viewUrl: string): PluginViewHost {
    const entries = new Map<number, { frame: HTMLIFrameElement; fail(message: string): void }>();
    const wrappers = new Map<string, ViewComponent>();
    let nextView = 1;
    let disposed = false;
    let observer: MutationObserver | null = null;

    /** Accent, font, motion preference and language all land on the root element; follow it. */
    const followAppearance = (doc: Document): void => {
        if (observer || typeof MutationObserver === "undefined") {
            return;
        }
        observer = new MutationObserver(() => {
            if (!endpoint.closed) {
                endpoint.send(REALM_VIEW_APPEARANCE, readAppearance(doc));
            }
        });
        observer.observe(doc.documentElement, { attributes: true, attributeFilter: ["class", "style", "lang"] });
    };

    const controller: ViewController = {
        viewUrl,
        get disposed() {
            return disposed;
        },
        attach: (frame, fail) => {
            const view = nextView++;
            entries.set(view, { frame, fail });
            return view;
        },
        loaded: (view, frameName, component, props) => {
            const entry = entries.get(view);
            if (!entry || endpoint.closed) {
                return;
            }
            const doc = entry.frame.ownerDocument;
            followAppearance(doc);
            const request: RealmViewMount = { view, frame: frameName, component, props, appearance: readAppearance(doc) };
            endpoint.call(REALM_VIEW_MOUNT, request).catch(error => {
                entries.get(view)?.fail(error instanceof Error ? error.message : String(error));
            });
        },
        update: (view, props) => {
            if (entries.has(view) && !endpoint.closed) {
                endpoint.send(REALM_VIEW_UPDATE, view, props);
            }
        },
        detach: view => {
            if (entries.delete(view) && !endpoint.closed) {
                endpoint.send(REALM_VIEW_UNMOUNT, view);
            }
        },
    };

    return {
        component: (ref, label) => {
            if (typeof ref !== "number" || !Number.isInteger(ref) || ref <= 0) {
                throw new Error("A view must name the component the plugin holds for it");
            }
            // A plugin may use one component for a panel and for any number of tabs; each is
            // named, to the author and to a screen reader, by what it was registered as.
            const key = `${ref}:${label}`;
            const known = wrappers.get(key);
            if (known) {
                return known;
            }
            const FramedView: ViewComponent = props => (
                controller.disposed ? null : (
                    <WorkspacePanelErrorBoundary regionLabel={label} isolationKey={`plugin-view:${ref}`}>
                        <FramedPluginView
                            controller={controller}
                            component={ref}
                            title={label}
                            viewProps={props as Record<string, unknown>}
                        />
                    </WorkspacePanelErrorBoundary>
                )
            );
            wrappers.set(key, FramedView);
            return FramedView;
        },
        icon: raw => {
            const svg = typeof raw === "object" && raw !== null ? (raw as { svg?: unknown }).svg : undefined;
            if (typeof svg !== "string" || svg.length > REALM_ICON_MAX_LENGTH || !/^<svg[\s>]/.test(svg)) {
                return undefined;
            }
            return <PluginIcon svg={svg} />;
        },
        fallbackIcon: () => <Puzzle className="w-4 h-4" />,
        methods: {
            [REALM_VIEW_FAILED]: (view: unknown, message: unknown) => {
                const text = String(message ?? "").slice(0, REALM_NOTIFICATION_MAX_LENGTH);
                entries.get(view as number)?.fail(text || "The view could not be drawn");
            },
            [REALM_VIEW_PRESSED]: (view: unknown) => {
                // A press inside a frame never reaches this page, so a menu or a popover left open
                // here would stay open over it. Repeat the press on the frame itself, where
                // everything that closes on a press elsewhere is listening.
                const frame = entries.get(view as number)?.frame;
                if (!frame?.isConnected) {
                    return;
                }
                if (typeof PointerEvent === "function") {
                    frame.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
                }
                frame.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
            },
        },
        dispose: () => {
            disposed = true;
            observer?.disconnect();
            observer = null;
            entries.clear();
        },
    };
}
