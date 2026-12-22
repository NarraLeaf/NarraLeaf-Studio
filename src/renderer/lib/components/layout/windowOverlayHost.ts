import { useLayoutEffect, useState } from "react";
import { useHostDocument } from "./hostWindow";

/**
 * The window's overlay layer — where a dialog raised from anywhere in the app is mounted.
 *
 * A centred dialog is `position: fixed` at `z-50`, which reads like "above everything". It is not:
 * `z-50` is only a rank WITHIN the nearest stacking context, and a dialog is rendered by whichever
 * component happens to open it — deep inside a dock panel, an editor tab, an inspector. An ancestor
 * with a z-index of its own seals the dialog under that ancestor's rank. The project panel's
 * slide-in sub-page is `absolute inset-0 z-10`, so the Live2D / Spine installer raised from it had a
 * ceiling of 10, and the shell chrome that sits above panel content — the dock seams
 * (`.nl-dock-divider`, 15) and the editor split sash (10) — painted straight across the dialog.
 *
 * So a dialog is portalled out of wherever it was raised. Not to `document.body`, which is where the
 * app's menus and popovers go: the window root is `isolate`, so a layer parked outside it also
 * outranks the title bar, and the backdrop then dims the window controls and swallows clicks on
 * minimise / maximise / close. This host is a child of the window root instead — outside every panel,
 * inside the one context where the title bar's `z-[20000]` still wins.
 *
 * `display: contents` so the host is not a box: it adds no layout to the shell's flex or grid, and —
 * the part that matters — creates no stacking context of its own, which is the whole defect it
 * exists to avoid.
 */
const WINDOW_ROOT_ATTRIBUTE = "data-nl-window-root";
const OVERLAY_HOST_ATTRIBUTE = "data-nl-window-overlay-host";

/** Marker props for a window shell's root element. Spread onto the root, nothing else. */
export const windowRootProps = { [WINDOW_ROOT_ATTRIBUTE]: "" } as const;

/**
 * One host per window, and the SAME element for the life of the window.
 *
 * Stable identity is what lets the host be re-homed below without disturbing anything: React treats
 * a portal's container by identity, so moving the node moves its children with it and remounts
 * nothing. A fresh element per dialog would instead tear the dialog down and build it again, losing
 * focus and any field the author had started filling in.
 *
 * Keyed by document rather than held in one variable because a detached editor
 * (`DetachedWindow`) draws part of this same React tree in a second window: a dialog it raises
 * belongs in the window the author is looking at, and a host node can only live in one document.
 */
const overlayHosts = new WeakMap<Document, HTMLElement>();

function ensureOverlayHost(doc: Document): HTMLElement {
    let overlayHost = overlayHosts.get(doc) ?? null;
    if (!overlayHost) {
        overlayHost = doc.createElement("div");
        overlayHost.setAttribute(OVERLAY_HOST_ATTRIBUTE, "");
        overlayHost.style.display = "contents";
        overlayHosts.set(doc, overlayHost);
    }
    if (!overlayHost.isConnected) {
        // Connected straight away, during the render that first asks for it: a dialog that mounts
        // already open runs its own mount effects in that same commit, and several of them reach for
        // a node inside the dialog — the paste wizard takes focus there so that Escape closes the
        // dialog instead of reaching the row underneath and committing it. `focus()` on a detached
        // node is silently a no-op, so deferring this by even one render breaks them.
        adopt(overlayHost);
    }
    return overlayHost;
}

/**
 * Put the host under the window root once that exists.
 *
 * The very first caller can run before the shell is in the document — a dialog mounted by the same
 * render pass as the shell around it — and then `document.body` is the only parent available. That
 * is the fallback a window with no marker keeps for good (a test rendering a dialog on its own, say),
 * and it is also where the host waits until the shell has committed.
 */
function adopt(host: HTMLElement): void {
    const doc = host.ownerDocument;
    const root = doc.querySelector<HTMLElement>(`[${WINDOW_ROOT_ATTRIBUTE}]`);
    const parent = root ?? doc.body;
    if (host.parentElement !== parent) {
        parent.appendChild(host);
    }
}

/** The element a dialog portals into, in whichever window the caller is drawn in. */
export function useWindowOverlayHost(): HTMLElement {
    const doc = useHostDocument();
    const [host, setHost] = useState(() => ensureOverlayHost(doc));
    // A subtree does not change window mid-life (a detached editor mounts its own copy), but the
    // host has to follow the document if one ever does - a portal into another window's node
    // renders nowhere visible rather than failing.
    const current = host.ownerDocument === doc ? host : ensureOverlayHost(doc);
    if (current !== host) {
        setHost(current);
    }
    useLayoutEffect(() => adopt(current), [current]);
    return current;
}

/**
 * The rank, among the window root's children, of what floats over the window's content without
 * being Studio's own: above every panel, seam and sash, below a dialog (`z-50`) and the title bar.
 */
const GUEST_LAYER_RANK = 40;

/**
 * Mount `layer` where something that floats over `origin` on somebody else's behalf belongs.
 *
 * Studio's own menus and popovers go to the body, above the whole window. What Studio draws for a
 * plugin - a menu, a list, a tooltip - is the plugin's doing in every way that matters to what it
 * may cover, so it goes here instead: a box of no size that is its own stacking context, which
 * caps whatever z-index the things inside it carry.
 *
 *  - `origin` in the window's content (a panel, an editor tab): under the window root, ranked
 *    above the content and below every dialog and the title bar. A dialog of Studio's that opens
 *    while a plugin's menu is up covers the menu.
 *  - `origin` inside a dialog: straight after that dialog in the overlay layer, at the dialog's
 *    own rank. Above the dialog it belongs to, and below any dialog opened after that one.
 *
 * `layer` is the caller's element, re-homed as the overlay host is: by identity, so nothing drawn
 * in it is remounted. A window with no marked root (a detached editor, a test) keeps it on the
 * body, where the rank still applies.
 */
export function mountLayerOver(origin: Element, layer: HTMLElement): void {
    const doc = origin.ownerDocument;
    layer.style.position = "fixed";
    layer.style.top = "0";
    layer.style.left = "0";
    layer.style.width = "0";
    layer.style.height = "0";
    const host = overlayHosts.get(doc);
    if (host?.contains(origin)) {
        let dialog: Element = origin;
        while (dialog.parentElement && dialog.parentElement !== host) {
            dialog = dialog.parentElement;
        }
        const rank = doc.defaultView?.getComputedStyle(dialog).zIndex ?? "";
        layer.style.zIndex = /^-?\d+$/.test(rank) ? rank : "50";
        if (layer.parentElement !== host || layer.previousElementSibling !== dialog) {
            host.insertBefore(layer, dialog.nextSibling);
        }
        return;
    }
    const parent = doc.querySelector<HTMLElement>(`[${WINDOW_ROOT_ATTRIBUTE}]`) ?? doc.body;
    layer.style.zIndex = String(GUEST_LAYER_RANK);
    if (layer.parentElement !== parent) {
        parent.appendChild(layer);
    }
}

/** Test seam: forget the window's host so each case starts from an empty document. */
export function resetWindowOverlayHostForTests(): void {
    const host = overlayHosts.get(document);
    host?.remove();
    overlayHosts.delete(document);
}
