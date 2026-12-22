import type { Session } from "electron";
import { AppProtocol } from "@shared/types/constants";
import { isPluginFrameHost } from "../protocol/pluginFrame";

/**
 * What a plugin's frame may be granted by the browser: nothing.
 *
 * A session with no permission handlers grants whatever is asked of it - notifications, the
 * clipboard, pointer lock, the rest. Most of those never reach a frame inside a page, because the
 * page has to delegate them and Studio's delegates none; this is for the ones that are not
 * delegated, and for whichever Chromium adds next. A plugin asks Studio for what it needs through
 * its `app`, where the answer can depend on what the author allowed.
 *
 * Everything else is answered as it was with no handler at all: granted. The session is shared
 * with the windows a game runs in, and this is not where what a game may do is decided.
 */

/** Whether an address - an origin, or a document's - is on a plugin frame's host. */
export function isPluginFrameAddress(address: string | null | undefined): boolean {
    if (!address) {
        return false;
    }
    try {
        const url = new URL(address);
        return url.protocol === `${AppProtocol}:` && isPluginFrameHost(url.hostname);
    } catch {
        return false;
    }
}

export type SessionPermissionRequest = {
    /** The origin that is asking, where the session names one. */
    requestingOrigin?: string | null;
    /** The document that is asking, where the session names one. */
    requestingUrl?: string | null;
};

export function decideSessionPermission(request: SessionPermissionRequest): boolean {
    return !isPluginFrameAddress(request.requestingOrigin) && !isPluginFrameAddress(request.requestingUrl);
}

/**
 * Installs both handlers on a session: the one asked when a page requests a permission, and the
 * one asked when a page checks whether it has one. A session keeps one of each, so this is the
 * only place either is set.
 */
export function guardSessionPermissions(session: Session): void {
    session.setPermissionRequestHandler((_webContents, _permission, callback, details) => {
        callback(decideSessionPermission({ requestingUrl: details.requestingUrl }));
    });
    session.setPermissionCheckHandler((_webContents, _permission, requestingOrigin, details) => (
        decideSessionPermission({ requestingOrigin, requestingUrl: details.requestingUrl })
    ));
}
