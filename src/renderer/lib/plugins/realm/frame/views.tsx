/**
 * Where a plugin's components are drawn when the plugin runs in a frame of its own.
 *
 * The components never leave this frame. Studio's page puts a second frame - a *view* - where a
 * panel, an editor tab or a preview goes, on this plugin's origin and with a document that runs no
 * script; because the two frames share an origin, this one can reach the view's document and
 * render into it. To the plugin a view is an ordinary React root. To Studio it is a rectangle it
 * positioned, whose contents it neither reads nor runs.
 *
 * One consequence a plugin author meets: `document` and `window` in plugin code are this frame's,
 * which is never shown. A component that needs the document it is drawn in takes it from an
 * element - `ref.current.ownerDocument` - as a component drawn through a portal would.
 */

import * as React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import type { RealmEndpoint } from "../endpoint";
import {
    REALM_ICON_MAX_LENGTH,
    REALM_STANDIN_EVENT,
    REALM_STANDIN_HIDE,
    REALM_STANDIN_SHOW,
    REALM_VIEW_APPEARANCE,
    REALM_VIEW_FAILED,
    REALM_VIEW_FREEZE,
    REALM_AMBIENT_VIEW,
    REALM_VIEW_KEY,
    REALM_VIEW_MOUNT,
    REALM_VIEW_PRESSED,
    REALM_VIEW_TIP,
    REALM_VIEW_UNMOUNT,
    REALM_VIEW_UPDATE,
    type RealmComponentRef,
    type RealmIcon,
    type RealmViewAppearance,
    type RealmViewFreeze,
    type RealmViewKey,
    type RealmViewMount,
    type RealmViewTip,
} from "../protocol";
import type { RealmViewRegistry } from "../realmApp";
import { setTooltipDelay, startTooltipTracking } from "@/lib/tooltip/tooltipController";
import { NOT_FROZEN, RealmFreezeContext, setAmbientFreeze } from "./freeze";
import { RealmViewContext, connectStandIns, contextMenuIsOpen, type RealmViewContextValue } from "./standIns";

export type RealmViewEnvironment = {
    /** The view frame Studio named, or null when this frame cannot reach it. */
    findFrame(name: string): Window | null;
    /** A document to draw an icon in before reading its markup back; never shown. */
    document: Document;
};

/**
 * A view is a sibling of this frame under Studio's page. The page itself is another origin, of
 * which only its list of frames can be read; a frame of another plugin refuses even its name.
 */
function findSiblingFrame(name: string): Window | null {
    const host = window.parent;
    for (let index = 0; index < host.length; index++) {
        try {
            const candidate = host[index];
            if (candidate !== window && candidate.name === name) {
                return candidate;
            }
        } catch {
            // Not this plugin's frame.
        }
    }
    return null;
}

type AnyComponent = React.ComponentType<Record<string, unknown>>;

type ViewBoundaryProps = {
    onError(message: string): void;
    children: React.ReactNode;
};

/**
 * Catches a component that throws while rendering and tells Studio, which then shows in the
 * view's place what it shows for a panel of its own that failed.
 */
class ViewBoundary extends React.Component<ViewBoundaryProps, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError(): { failed: boolean } {
        return { failed: true };
    }

    componentDidCatch(error: unknown): void {
        this.props.onError(error instanceof Error ? error.message : String(error));
    }

    render(): React.ReactNode {
        return this.state.failed ? null : this.props.children;
    }
}

type MountedView = {
    root: Root;
    document: Document;
    component: AnyComponent;
    props: Record<string, unknown>;
    /** What the components drawn in this view read to know where they are. */
    context: RealmViewContextValue;
    freeze: RealmViewFreeze;
    stopListening(): void;
};

function readFreeze(raw: RealmViewFreeze | undefined): RealmViewFreeze {
    return raw && raw.frozen === true ? { frozen: true, reason: String(raw.reason ?? "") } : NOT_FROZEN;
}

const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta"]);
/** The keys that walk a menu and choose from it. */
const MENU_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Home", "End"]);

/**
 * The keys Studio is told about: Escape, the function keys, and anything pressed with Ctrl, Alt
 * or the command key - what a shortcut or a dismissal is made of. Plain typing stays in the view.
 */
function isStudioKey(event: KeyboardEvent): boolean {
    if (MODIFIER_KEYS.has(event.key)) {
        return false;
    }
    return event.key === "Escape" || /^F\d{1,2}$/.test(event.key) || event.ctrlKey || event.metaKey || event.altKey;
}

function applyAppearance(doc: Document, appearance: RealmViewAppearance): void {
    const root = doc.documentElement;
    root.className = appearance.className;
    root.style.cssText = appearance.style;
    root.lang = appearance.lang;
}

export function createRealmViews(
    endpoint: RealmEndpoint,
    environment: RealmViewEnvironment = { findFrame: findSiblingFrame, document },
): RealmViewRegistry {
    const refs = new WeakMap<object, RealmComponentRef>();
    const components = new Map<RealmComponentRef, AnyComponent>();
    let nextRef = 1;

    const views = new Map<number, MountedView>();
    /** Every document this frame draws in: the views, and the contents of open dialogs. */
    const documents = new Set<Document>();
    let appearance: RealmViewAppearance | null = null;
    const standInListeners = new Map<number, (name: string, args: unknown[]) => void>();
    let nextStandIn = 1;

    /**
     * Start drawing in a document Studio put on screen. Studio's page hears nothing of what
     * happens inside a frame, so two things are passed on from here: a press, which is what
     * closes a menu left open outside, and the keys Studio may want.
     */
    const adopt = (doc: Document, view: number, standIn?: number): (() => void) => {
        documents.add(doc);
        if (appearance) {
            applyAppearance(doc, appearance);
        }
        const onPress = (): void => endpoint.send(REALM_VIEW_PRESSED, view, standIn);
        const onKey = (event: KeyboardEvent): void => {
            // After the plugin's own handlers, which may have answered the key themselves.
            if (event.defaultPrevented || event.isComposing || event.keyCode === 229) {
                return;
            }
            // A context menu that is up is walked with the arrows, as Studio's menus are - and
            // those keys then do nothing else here: no caret moves, no button is pressed.
            const forMenu = contextMenuIsOpen() && MENU_KEYS.has(event.key);
            if (forMenu) {
                event.preventDefault();
            } else if (!isStudioKey(event)) {
                return;
            }
            const key: RealmViewKey = {
                key: event.key,
                code: event.code,
                ctrlKey: event.ctrlKey,
                shiftKey: event.shiftKey,
                altKey: event.altKey,
                metaKey: event.metaKey,
                repeat: event.repeat,
            };
            endpoint.send(REALM_VIEW_KEY, view, key, standIn);
        };
        doc.addEventListener("pointerdown", onPress, true);
        doc.addEventListener("keydown", onKey);
        // Tooltips: which control, and when, is decided here, by the code Studio's own window
        // runs; the bubble is Studio's to draw, since nothing drawn here can leave the view.
        const stopTips = startTooltipTracking(doc, target => {
            if (endpoint.closed) {
                return;
            }
            if (!target) {
                endpoint.send(REALM_VIEW_TIP, view, null, standIn);
                return;
            }
            const box = target.anchor.getBoundingClientRect();
            const tip: RealmViewTip = {
                rect: { x: box.left, y: box.top, width: box.width, height: box.height },
                text: target.text,
                side: target.side,
                ...(target.shortcut ? { shortcut: target.shortcut } : {}),
            };
            endpoint.send(REALM_VIEW_TIP, view, tip, standIn);
        });
        return () => {
            stopTips();
            documents.delete(doc);
            doc.removeEventListener("pointerdown", onPress, true);
            doc.removeEventListener("keydown", onKey);
        };
    };

    const render = (id: number, view: MountedView): void => {
        const Component = view.component;
        view.root.render(
            <ViewBoundary onError={message => endpoint.send(REALM_VIEW_FAILED, id, message)}>
                <RealmViewContext.Provider value={view.context}>
                    <RealmFreezeContext.Provider value={view.freeze}>
                        <Component {...view.props} />
                    </RealmFreezeContext.Provider>
                </RealmViewContext.Provider>
            </ViewBoundary>,
        );
    };

    const unmount = (id: number): void => {
        const view = views.get(id);
        if (!view) {
            return;
        }
        views.delete(id);
        view.stopListening();
        try {
            view.root.unmount();
        } catch {
            // The view's document went away with its frame; there is nothing left to take down.
        }
    };

    endpoint.expose({
        [REALM_VIEW_MOUNT]: (request: RealmViewMount) => {
            // Mounted again under the same number: Studio loaded the view's frame afresh, and the
            // document the old root drew in is gone.
            unmount(request.view);
            const component = components.get(request.component);
            if (!component) {
                throw new Error("The view names a component this plugin did not register");
            }
            const frame = environment.findFrame(request.frame);
            const doc = frame?.document;
            const container = doc?.getElementById("root");
            if (!doc || !container) {
                throw new Error("The view's frame cannot be reached from the plugin's frame");
            }
            appearance = request.appearance;
            setTooltipDelay(appearance.tipDelay);
            const view: MountedView = {
                root: createRoot(container),
                document: doc,
                component,
                props: request.props ?? {},
                context: { view: request.view, document: doc },
                freeze: readFreeze(request.freeze),
                stopListening: adopt(doc, request.view),
            };
            views.set(request.view, view);
            render(request.view, view);
        },
        [REALM_VIEW_UPDATE]: (id: number, props: Record<string, unknown>) => {
            const view = views.get(id);
            if (view) {
                view.props = props ?? {};
                render(id, view);
            }
        },
        [REALM_VIEW_FREEZE]: (id: number, freeze: RealmViewFreeze) => {
            if (id === REALM_AMBIENT_VIEW) {
                setAmbientFreeze(readFreeze(freeze));
                return;
            }
            const view = views.get(id);
            if (view) {
                view.freeze = readFreeze(freeze);
                render(id, view);
            }
        },
        [REALM_VIEW_UNMOUNT]: (id: number) => unmount(id),
        [REALM_VIEW_APPEARANCE]: (next: RealmViewAppearance) => {
            appearance = next;
            setTooltipDelay(next.tipDelay);
            for (const doc of documents) {
                applyAppearance(doc, next);
            }
        },
        [REALM_STANDIN_EVENT]: (standIn: number, name: string, args: unknown[]) => {
            standInListeners.get(standIn)?.(String(name), Array.isArray(args) ? args : []);
        },
    });

    const icon = (node: unknown): RealmIcon | undefined => {
        if (!React.isValidElement(node)) {
            return undefined;
        }
        // Drawn once, off screen, and read back as markup: Studio is sent what the icon looks
        // like, not the element that draws it.
        const holder = environment.document.createElement("div");
        const root = createRoot(holder);
        try {
            flushSync(() => root.render(node));
            const svg = holder.querySelector("svg");
            if (!svg) {
                return undefined;
            }
            // Serialized as XML, which declares the namespace an image needs and closes every
            // element; the markup a document holds for the same icon does neither.
            const markup = new XMLSerializer().serializeToString(svg);
            return markup.length <= REALM_ICON_MAX_LENGTH ? { svg: markup } : undefined;
        } catch {
            return undefined;
        } finally {
            root.unmount();
        }
    };

    connectStandIns({
        nextId: () => nextStandIn++,
        show: request => endpoint.send(REALM_STANDIN_SHOW, request),
        hide: (view, standIn) => endpoint.send(REALM_STANDIN_HIDE, view, standIn),
        listen: (standIn, handler) => {
            standInListeners.set(standIn, handler);
            return () => {
                if (standInListeners.get(standIn) === handler) {
                    standInListeners.delete(standIn);
                }
            };
        },
        icon,
        adoptDialog: (frameName, view, standIn) => {
            const doc = environment.findFrame(frameName)?.document;
            const root = doc?.getElementById("root");
            if (!doc || !root) {
                return null;
            }
            return { root, document: doc, release: adopt(doc, view, standIn) };
        },
    });

    return {
        component: (component: unknown): RealmComponentRef => {
            if (typeof component !== "function" && (typeof component !== "object" || component === null)) {
                throw new Error("A view's component must be a React component");
            }
            const known = refs.get(component);
            if (known !== undefined) {
                return known;
            }
            const ref = nextRef++;
            refs.set(component, ref);
            components.set(ref, component as AnyComponent);
            return ref;
        },
        icon,
    };
}
