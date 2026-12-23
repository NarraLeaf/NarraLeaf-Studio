import path from "path";
import { fileURLToPath } from "url";
import { AppHost, AppProtocol } from "@shared/types/constants";
import { WindowAppType } from "@shared/types/window";
import { isPluginFrameDocumentPath, isPluginFrameHost } from "../protocol/pluginFrame";

export type NavigationDecision =
    | { allowed: true }
    | { allowed: false; reason: string };

export type WindowNavigationRequest = {
    url: string;
    /** The address of the window's own page: its top document, whichever frame is navigating. */
    currentUrl?: string;
    isMainFrame: boolean;
    windowType: WindowAppType;
    appEntryPath: string;
    /**
     * Set when this window hosts plugin frames and the navigation is to one's document: whether
     * the window's own page started it. A frame Studio's page creates is the only way one loads.
     */
    pluginFrame?: { initiatedByMainFrame: boolean };
};

export function decideWindowNavigation(request: WindowNavigationRequest): NavigationDecision {
    const target = parseUrl(request.url);
    if (!target) {
        return deny("Invalid navigation URL");
    }

    // Only the page itself may go where the page already is. `currentUrl` is the page's address
    // for every frame in the window, so asked of a frame this would wave through a frame loading
    // the window's own page inside itself - with the page's code, on the page's origin.
    if (request.isMainFrame && isSameDocumentNavigation(request.currentUrl, target)) {
        return { allowed: true };
    }

    if (!request.isMainFrame) {
        if (isBlankDocument(target)) {
            return { allowed: true };
        }
        // A plugin frame loads exactly one document, once, because the workspace page put it
        // there. A frame navigating itself, or another frame, is refused like any other subframe
        // navigation - which is also what stops a plugin replacing its document with one that was
        // not served with the frame's policy.
        if (request.pluginFrame
            && request.windowType === WindowAppType.Workspace
            && request.pluginFrame.initiatedByMainFrame
            && isPluginFrameDocument(target)) {
            return { allowed: true };
        }
        return deny("Subframe navigation is not allowed");
    }

    if (isOwnFileEntry(target, request.appEntryPath)) {
        return { allowed: true };
    }

    if (isOwnAppWindowEntry(target, request.windowType)) {
        return { allowed: true };
    }

    return deny("Main frame navigation is restricted to the window application entry");
}

function parseUrl(url: string): URL | null {
    try {
        return new URL(url);
    } catch {
        return null;
    }
}

function deny(reason: string): NavigationDecision {
    return { allowed: false, reason };
}

function isPluginFrameDocument(url: URL): boolean {
    return url.protocol === `${AppProtocol}:`
        && isPluginFrameHost(url.hostname)
        && isPluginFrameDocumentPath(url.pathname)
        && url.search === ""
        && url.hash === "";
}

function isBlankDocument(url: URL): boolean {
    return url.href === "about:blank";
}

function isSameDocumentNavigation(currentUrl: string | undefined, target: URL): boolean {
    if (!currentUrl) {
        return false;
    }

    const current = parseUrl(currentUrl);
    if (!current) {
        return false;
    }

    current.hash = "";
    const normalizedTarget = new URL(target.href);
    normalizedTarget.hash = "";
    return current.href === normalizedTarget.href;
}

function isOwnFileEntry(url: URL, appEntryPath: string): boolean {
    if (url.protocol !== "file:") {
        return false;
    }

    try {
        return path.resolve(fileURLToPath(url)) === path.resolve(appEntryPath);
    } catch {
        return false;
    }
}

function isOwnAppWindowEntry(url: URL, windowType: WindowAppType): boolean {
    if (url.protocol !== `${AppProtocol}:` || url.hostname !== AppHost.Windows) {
        return false;
    }

    const pathname = decodePathname(url.pathname);
    if (!pathname) {
        return false;
    }

    return path.posix.normalize(pathname) === `/${windowType}/index.html`;
}

function decodePathname(pathname: string): string | null {
    try {
        return decodeURIComponent(pathname);
    } catch {
        return null;
    }
}
