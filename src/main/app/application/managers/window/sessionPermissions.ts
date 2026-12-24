import type { Session, WebContents } from "electron";
import { AppProtocol } from "@shared/types/constants";
import { isGamePermissionGranted, refuseBluetoothDevices } from "@shared/utils/gamePermissions";
import { isPluginFrameHost } from "../protocol/pluginFrame";

/**
 * What the browser may grant a page, on the session every Studio window shares.
 *
 * A session with no permission handlers grants whatever is asked of it - the camera, notifications,
 * the clipboard, pointer lock, the rest. Two kinds of page here are held to less:
 *
 * - **A plugin's frame** is granted nothing. Most permissions never reach a frame inside a page,
 *   because the page has to delegate them and Studio's delegates none; this is for the ones that
 *   are not delegated, and for whichever Chromium adds next. A plugin asks Studio for what it needs
 *   through its `app`, where the answer can depend on what the author allowed.
 * - **A window a game runs in** is granted what a built game is, from the same list; see
 *   `gamePermissions.ts`. It is known by its `webContents`, since every Studio window's page is a
 *   `file://` document and an address cannot tell them apart.
 *
 * Studio's own pages are answered as they were with no handler at all: granted.
 */

/** The windows a game runs in, by `webContents` id. */
const gameWindows = new Set<number>();

/**
 * Hold a window to what a game may be granted, for as long as it exists. Call it before the window
 * loads its document, so the first thing its page asks for is already answered by it.
 */
export function holdToGamePermissions(contents: Pick<WebContents, "id" | "on" | "once">): void {
    const { id } = contents;
    gameWindows.add(id);
    contents.once("destroyed", () => gameWindows.delete(id));
    refuseBluetoothDevices(contents);
}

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
    /** Electron's name for what is asked for. */
    permission: string;
    /** The window that is asking, or null where the session names none. */
    webContentsId: number | null;
    /** The origin that is asking, where the session names one. */
    requestingOrigin?: string | null;
    /** The document that is asking, where the session names one. */
    requestingUrl?: string | null;
};

/**
 * A question that names no window comes from a worker, and whose worker it is cannot be told: a
 * game's script can start one as well as Studio can. It is answered as a game's. Studio's own
 * workers ask for nothing.
 */
export function decideSessionPermission(request: SessionPermissionRequest): boolean {
    if (isPluginFrameAddress(request.requestingOrigin) || isPluginFrameAddress(request.requestingUrl)) {
        return false;
    }
    if (request.webContentsId === null || gameWindows.has(request.webContentsId)) {
        return isGamePermissionGranted(request.permission);
    }
    return true;
}

/**
 * Installs the session's handlers: the one asked when a page requests a permission, the one asked
 * when a page checks whether it has one, and the one asked whether a page may keep a USB, HID or
 * serial device. A session keeps one of each, so this is the only place any of them is set.
 *
 * The last one names no window, and refuses every page. No Studio page talks to such a device, and
 * without the handler a page kept only what it was given by the picking events nothing here answers,
 * which is none.
 */
export function guardSessionPermissions(session: Session): void {
    session.setPermissionRequestHandler((webContents, permission, callback, details) => {
        callback(decideSessionPermission({
            permission,
            webContentsId: webContents?.id ?? null,
            requestingUrl: details.requestingUrl,
        }));
    });
    session.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => (
        decideSessionPermission({
            permission,
            webContentsId: webContents?.id ?? null,
            requestingOrigin,
            requestingUrl: details.requestingUrl,
        })
    ));
    session.setDevicePermissionHandler(() => false);
}
