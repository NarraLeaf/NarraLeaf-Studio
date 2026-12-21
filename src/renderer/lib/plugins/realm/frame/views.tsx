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
    REALM_VIEW_APPEARANCE,
    REALM_VIEW_FAILED,
    REALM_VIEW_MOUNT,
    REALM_VIEW_PRESSED,
    REALM_VIEW_UNMOUNT,
    REALM_VIEW_UPDATE,
    type RealmComponentRef,
    type RealmIcon,
    type RealmViewAppearance,
    type RealmViewMount,
} from "../protocol";
import type { RealmViewRegistry } from "../realmApp";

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
    stopListening(): void;
};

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

    const render = (id: number, view: MountedView): void => {
        const Component = view.component;
        view.root.render(
            <ViewBoundary onError={message => endpoint.send(REALM_VIEW_FAILED, id, message)}>
                <Component {...view.props} />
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
            applyAppearance(doc, request.appearance);
            const onPress = (): void => endpoint.send(REALM_VIEW_PRESSED, request.view);
            doc.addEventListener("pointerdown", onPress, true);
            const view: MountedView = {
                root: createRoot(container),
                document: doc,
                component,
                props: request.props ?? {},
                stopListening: () => doc.removeEventListener("pointerdown", onPress, true),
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
        [REALM_VIEW_UNMOUNT]: (id: number) => unmount(id),
        [REALM_VIEW_APPEARANCE]: (next: RealmViewAppearance) => {
            for (const view of views.values()) {
                applyAppearance(view.document, next);
            }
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
        icon: (node: unknown): RealmIcon | undefined => {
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
        },
    };
}
