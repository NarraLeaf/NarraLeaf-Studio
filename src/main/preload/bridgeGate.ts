/**
 * Whether the document a preload finds itself in is one that gets Studio's bridge.
 *
 * Two kinds do not:
 *
 *  - **A frame inside a window's page.** The preload is not run there - a window is created with
 *    `nodeIntegrationInSubFrames` off (`windowWebPreferences`) - and a frame inside the page may be
 *    a plugin's. If the preload ever did run in one, this is where it stops: the bridge is the
 *    whole of what a page may ask the main process for, as the window.
 *  - **A detached editor window** (see `detachedWindowGuard`), which runs this preload too -
 *    Electron gives a popup its opener's webPreferences. The privileged bootstrap bridge is revoked
 *    once, by the renderer that used it, on the module instance belonging to ITS document
 *    (`harden()` in ipc/interface). A popup gets a fresh module instance, so its bridge would still
 *    be un-hardened, and the opener can reach straight into a same-origin popup's globals - handing
 *    every workspace renderer a way to conjure back the filesystem access bootstrap took away.
 *    Nothing is lost by refusing: the detached window has no scripts of its own, its contents are
 *    portalled in from the opener's React tree, and that tree calls IPC through the opener's own
 *    bridge. Detected as "opened by another document, and still blank": every real Studio window
 *    loads its app:// entry, and only a popup has an opener.
 */
export type PreloadDocument = {
    /** `window.top === window`. */
    isTop: boolean;
    /** `window.opener !== null`. */
    hasOpener: boolean;
    href: string;
};

export type BridgeDecision = { expose: true } | { expose: false; why: "frame" | "detached" };

export function decideBridge(document: PreloadDocument): BridgeDecision {
    if (!document.isTop) {
        return { expose: false, why: "frame" };
    }
    if (document.hasOpener || document.href === "about:blank") {
        return { expose: false, why: "detached" };
    }
    return { expose: true };
}
