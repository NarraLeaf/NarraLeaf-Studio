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
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import type { RealmEndpoint, RealmMethod } from "./endpoint";
import {
    StandInLayer,
    clampToFrame,
    sanitizeStandIn,
    type StandInDialogTarget,
    type StandInState,
} from "./hostStandIns";
import {
    REALM_ICON_MAX_LENGTH,
    REALM_NOTIFICATION_MAX_LENGTH,
    REALM_STANDINS_PER_VIEW,
    REALM_STANDIN_EVENT,
    REALM_STANDIN_HIDE,
    REALM_STANDIN_SHOW,
    REALM_VIEW_APPEARANCE,
    REALM_VIEW_FAILED,
    REALM_VIEW_FREEZE,
    REALM_VIEW_KEY,
    REALM_VIEW_MOUNT,
    REALM_VIEW_PRESSED,
    REALM_VIEW_UNMOUNT,
    REALM_VIEW_UPDATE,
    type RealmComponentRef,
    type RealmViewAppearance,
    type RealmViewFreeze,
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

/** What a view's component hands the host so it can be reached from the channel. */
type ViewAttachment = {
    frame: HTMLIFrameElement;
    /** Where keys pressed in the view are repeated; see the `ui.views.key` method. */
    keys: HTMLElement;
    fail(message: string): void;
    /** Called with the view's stand-ins whenever they change. */
    showStandIns(standIns: StandInState[]): void;
};

type ViewController = {
    readonly viewUrl: string;
    readonly pluginName: string | undefined;
    readonly disposed: boolean;
    attach(attachment: ViewAttachment): number;
    /** Tell the plugin what happened in one of a view's stand-ins. */
    emit(view: number, standIn: number, name: string, ...args: unknown[]): void;
    /** The frame a stand-in was opened from: the view's own, or that of the dialog it is inside. */
    frameOf(view: number, within: number | undefined): HTMLIFrameElement | undefined;
    registerDialog(view: number, standIn: number, target: StandInDialogTarget | null): void;
    loaded(view: number, frameName: string, component: RealmComponentRef, props: Record<string, unknown>, freeze: RealmViewFreeze): void;
    update(view: number, props: Record<string, unknown>): void;
    /** A hook: whether writing controls are off where the view is drawn, and the sentence for it. */
    useFreeze(): RealmViewFreeze;
    freeze(view: number, freeze: RealmViewFreeze): void;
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
    const keysRef = React.useRef<HTMLSpanElement | null>(null);
    const [standIns, setStandIns] = React.useState<StandInState[]>([]);
    const viewRef = React.useRef<number | null>(null);
    const mountedRef = React.useRef(false);
    const propsRef = React.useRef(viewProps);
    propsRef.current = viewProps;
    // Asked here, where the view sits in the window, so the answer is the one a panel of Studio's
    // own would get in this place.
    const { frozen, reason } = controller.useFreeze();
    const freezeRef = React.useRef<RealmViewFreeze>({ frozen, reason });
    freezeRef.current = { frozen, reason };
    const [failure, setFailure] = React.useState<string | null>(null);
    // How the plugin's frame finds this one among its siblings. Not a secret: a frame of another
    // origin can read neither the name nor anything behind it.
    const name = React.useMemo(() => `nls-plugin-view-${nextFrameName++}-${Math.random().toString(36).slice(2)}`, []);

    React.useLayoutEffect(() => {
        const frame = frameRef.current;
        const keys = keysRef.current;
        if (!frame || !keys || controller.disposed) {
            return undefined;
        }
        const view = controller.attach({ frame, keys, fail: setFailure, showStandIns: setStandIns });
        viewRef.current = view;
        // Every load, not only the first: a frame that React moved in the document loads again,
        // and the plugin has to render into the new document.
        const onLoad = (): void => {
            mountedRef.current = true;
            controller.loaded(view, name, component, propsRef.current, freezeRef.current);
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

    React.useEffect(() => {
        if (viewRef.current !== null && mountedRef.current) {
            controller.freeze(viewRef.current, { frozen, reason });
        }
    }, [controller, frozen, reason]);

    // When a list goes away, the control Studio drew for it goes with the focus it held, and the
    // window is left with focus on nothing. Hand it back to the frame the list was opened from,
    // where it was before - unless the author has since put it somewhere of their own choosing.
    // Only lists: a dialog and a menu see to their own focus, as they do anywhere in Studio.
    const shown = React.useRef<StandInState[]>([]);
    React.useEffect(() => {
        const before = shown.current;
        shown.current = standIns;
        const gone = before.find(state =>
            (state.kind === "select" || state.kind === "combobox") && !standIns.some(now => now.id === state.id));
        const frame = gone && viewRef.current !== null ? controller.frameOf(viewRef.current, gone.within) : undefined;
        if (!frame?.isConnected) {
            return;
        }
        const doc = frame.ownerDocument;
        if (doc.activeElement === null || doc.activeElement === doc.body) {
            frame.focus();
        }
    }, [controller, standIns]);

    const emit = React.useCallback((standIn: number, name: string, ...args: unknown[]): void => {
        if (viewRef.current !== null) {
            controller.emit(viewRef.current, standIn, name, ...args);
        }
    }, [controller]);

    const registerDialog = React.useCallback((standIn: number, target: StandInDialogTarget | null): void => {
        if (viewRef.current !== null) {
            controller.registerDialog(viewRef.current, standIn, target);
        }
    }, [controller]);

    if (failure !== null) {
        // Handed to the boundary around this view, which shows what Studio shows for a panel of
        // its own that failed and offers to try again.
        throw new Error(failure);
    }
    return (
        <div className="relative h-full w-full">
            <iframe
                ref={frameRef}
                name={name}
                title={title}
                // No `allow-scripts`: this document runs nothing. `allow-same-origin` is what puts
                // it on the plugin's origin, where the plugin's own frame can reach it and nobody
                // else.
                sandbox="allow-same-origin"
                className="block h-full w-full border-0"
            />
            {/* Never shown and never focused: only somewhere for a key pressed inside the view to
                be repeated from, as one typed into a text field. */}
            <span ref={keysRef} contentEditable="true" suppressContentEditableWarning hidden />
            {/* Studio's own components, over the places in the view the plugin asked for them.
                Siblings of the frame, so they scroll, hide and are covered exactly as it is. */}
            <StandInLayer
                standIns={standIns}
                origin={frameRef}
                emit={emit}
                viewUrl={controller.viewUrl}
                pluginName={controller.pluginName}
                registerDialog={registerDialog}
            />
        </div>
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

export type PluginViewHostOptions = {
    /** In place of Studio's own freeze hook, for where there is no workspace around the view. */
    useFreeze?: () => RealmViewFreeze;
    /** The plugin's name, shown on the dialogs Studio draws for it. */
    pluginName?: string;
};

function useWorkspaceFreezeForView(): RealmViewFreeze {
    const guard = useFreezeGuard();
    return { frozen: guard.frozen, reason: guard.reason };
}

export function createPluginViewHost(
    endpoint: RealmEndpoint,
    viewUrl: string,
    options: PluginViewHostOptions = {},
): PluginViewHost {
    const entries = new Map<number, ViewAttachment & {
        standIns: Map<number, StandInState>;
        dialogs: Map<number, StandInDialogTarget>;
        /**
         * Stand-ins that have been closed. The plugin numbers each opening afresh, so a request
         * to show one of these is always a late one, sent before the plugin heard it had closed.
         */
        closed: Set<number>;
    }>();
    const forget = (entry: { standIns: Map<number, StandInState>; closed: Set<number>; showStandIns(list: StandInState[]): void }, standIn: number): void => {
        if (entry.closed.size > 512) {
            entry.closed.clear();
        }
        entry.closed.add(standIn);
        let changed = entry.standIns.delete(standIn);
        // What was opened from inside a dialog goes with the dialog.
        for (const [id, state] of entry.standIns) {
            if (state.within === standIn) {
                entry.closed.add(id);
                entry.standIns.delete(id);
                changed = true;
            }
        }
        if (changed) {
            entry.showStandIns([...entry.standIns.values()]);
        }
    };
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
        attach: attachment => {
            const view = nextView++;
            entries.set(view, { ...attachment, standIns: new Map(), dialogs: new Map(), closed: new Set() });
            return view;
        },
        emit: (view, standIn, name, ...args) => {
            // Only about a stand-in that is up. Studio's menu, for one, reports closing by every
            // route it closed by - the row that was pressed, and focus having moved to press it.
            if (endpoint.closed || !entries.get(view)?.standIns.has(standIn)) {
                return;
            }
            endpoint.send(REALM_STANDIN_EVENT, standIn, name, args);
            // Closing is Studio's to do, and it is done now: the plugin is told, not asked.
            // A list or a menu left up would sit closed over the plugin's own control. A dialog
            // left up is worse - it covers the window, the Plugins panel included, so a plugin
            // that never answered would leave the author no way out but to quit. A plugin's own
            // dialog in its own panel may refuse to close; one drawn over Studio may not.
            const entry = entries.get(view);
            if (entry && name === "close") {
                forget(entry, standIn);
            }
        },
        frameOf: (view, within) => {
            const entry = entries.get(view);
            return within === undefined ? entry?.frame : entry?.dialogs.get(within)?.frame;
        },
        registerDialog: (view, standIn, target) => {
            const dialogs = entries.get(view)?.dialogs;
            if (target) {
                dialogs?.set(standIn, target);
            } else {
                dialogs?.delete(standIn);
            }
        },
        pluginName: options.pluginName,
        useFreeze: options.useFreeze ?? useWorkspaceFreezeForView,
        freeze: (view, freeze) => {
            if (entries.has(view) && !endpoint.closed) {
                endpoint.send(REALM_VIEW_FREEZE, view, freeze);
            }
        },
        loaded: (view, frameName, component, props, freeze) => {
            const entry = entries.get(view);
            if (!entry || endpoint.closed) {
                return;
            }
            const doc = entry.frame.ownerDocument;
            followAppearance(doc);
            const request: RealmViewMount = { view, frame: frameName, component, props, appearance: readAppearance(doc), freeze };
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

    const icon = (raw: unknown): React.ReactNode => {
        const svg = typeof raw === "object" && raw !== null ? (raw as { svg?: unknown }).svg : undefined;
        if (typeof svg !== "string" || svg.length > REALM_ICON_MAX_LENGTH || !/^<svg[\s>]/.test(svg)) {
            return undefined;
        }
        return <PluginIcon svg={svg} />;
    };

    /**
     * Whether the author is in this frame right now: Studio's window has focus, and within it the
     * frame does. Keys are only repeated from a frame that passes, so a plugin cannot press
     * Studio's shortcuts while the author is working somewhere else.
     */
    const holdsFocus = (frame: HTMLIFrameElement): boolean => {
        const doc = frame.ownerDocument;
        return frame.isConnected && doc.hasFocus() && doc.activeElement === frame;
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
        icon,
        fallbackIcon: () => <Puzzle className="w-4 h-4" />,
        methods: {
            [REALM_VIEW_FAILED]: (view: unknown, message: unknown) => {
                const text = String(message ?? "").slice(0, REALM_NOTIFICATION_MAX_LENGTH);
                entries.get(view as number)?.fail(text || "The view could not be drawn");
            },
            [REALM_VIEW_PRESSED]: (view: unknown, standIn?: unknown) => {
                // A press inside a frame never reaches this page, so a menu or a popover left open
                // here would stay open over it. Repeat the press on the frame itself, where
                // everything that closes on a press elsewhere is listening.
                const entry = entries.get(view as number);
                const frame = typeof standIn === "number" ? entry?.dialogs.get(standIn)?.frame : entry?.frame;
                if (!frame?.isConnected) {
                    return;
                }
                if (typeof PointerEvent === "function") {
                    frame.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
                }
                frame.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
            },
            [REALM_VIEW_KEY]: (view: unknown, raw: unknown, standIn?: unknown) => {
                // A key pressed inside a frame never reaches this page either. Repeated here it
                // closes the dialog or menu it was pressed over, and reaches Studio's shortcuts -
                // from an element that reads as a text field, so only the shortcuts Studio allows
                // while typing can fire. See `RealmViewKey`.
                const entry = entries.get(view as number);
                const target = typeof standIn === "number"
                    ? entry?.dialogs.get(standIn)
                    : entry && { frame: entry.frame, keys: entry.keys };
                if (!target || !holdsFocus(target.frame) || typeof raw !== "object" || raw === null) {
                    return;
                }
                const key = raw as Record<string, unknown>;
                if (typeof key.key !== "string" || key.key.length > 32) {
                    return;
                }
                const KeyEvent = target.keys.ownerDocument.defaultView?.KeyboardEvent ?? KeyboardEvent;
                target.keys.dispatchEvent(new KeyEvent("keydown", {
                    key: key.key,
                    code: typeof key.code === "string" ? key.code.slice(0, 32) : "",
                    ctrlKey: key.ctrlKey === true,
                    shiftKey: key.shiftKey === true,
                    altKey: key.altKey === true,
                    metaKey: key.metaKey === true,
                    repeat: key.repeat === true,
                    bubbles: true,
                    cancelable: true,
                }));
            },
            [REALM_STANDIN_SHOW]: (raw: unknown) => {
                const { view, state } = sanitizeStandIn(raw, icon);
                const entry = entries.get(view);
                if (!entry || entry.closed.has(state.id)) {
                    return;
                }
                if (!entry.standIns.has(state.id) && entry.standIns.size >= REALM_STANDINS_PER_VIEW) {
                    throw new Error("A view has more components open over the window than Studio draws for a plugin");
                }
                const origin = state.within === undefined ? entry.frame : entry.dialogs.get(state.within)?.frame;
                entry.standIns.set(state.id, { ...state, rect: clampToFrame(state.rect, origin) });
                entry.showStandIns([...entry.standIns.values()]);
            },
            [REALM_STANDIN_HIDE]: (view: unknown, standIn: unknown) => {
                const entry = entries.get(view as number);
                if (entry && typeof standIn === "number") {
                    forget(entry, standIn);
                }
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
