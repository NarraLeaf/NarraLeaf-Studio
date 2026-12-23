import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import type { Session, WebContents } from "electron";
import { isGamePermissionGranted } from "@shared/utils/gamePermissions";
import { pluginFrameHost } from "../protocol/pluginFrame";
import {
    decideSessionPermission,
    guardSessionPermissions,
    holdToGamePermissions,
    isPluginFrameAddress,
} from "./sessionPermissions";

const frameOrigin = `app://${pluginFrameHost("com.example.demo")}`;
const STUDIO_PAGE = "file:///C:/Studio/dist/windows/workspace/index.html";
const WORKSPACE = 1;
const DEV_MODE = 2;
const PERMISSIONS = [
    "notifications", "clipboard-read", "clipboard-sanitized-write", "media", "display-capture", "pointerLock",
    "fullscreen", "geolocation", "midi", "usb", "hid", "serial", "something-new",
];

/** A session with the handlers installed, asked the way Electron asks it. */
function installedSession() {
    type Asker = { id: number } | null;
    type Request = (wc: Asker, permission: string, callback: (granted: boolean) => void, details: { requestingUrl: string }) => void;
    type Check = (wc: Asker, permission: string, requestingOrigin: string, details: { requestingUrl?: string }) => boolean;
    const handlers: { request?: Request; check?: Check; device?: () => boolean } = {};
    guardSessionPermissions({
        setPermissionRequestHandler: (handler: Request) => void (handlers.request = handler),
        setPermissionCheckHandler: (handler: Check) => void (handlers.check = handler),
        setDevicePermissionHandler: (handler: () => boolean) => void (handlers.device = handler),
    } as unknown as Session);
    const asker = (id: number | null): Asker => (id === null ? null : { id });
    return {
        requested: (id: number | null, permission: string, requestingUrl: string): boolean => {
            let granted: boolean | undefined;
            handlers.request!(asker(id), permission, answer => void (granted = answer), { requestingUrl });
            return granted!;
        },
        checked: (id: number | null, permission: string, origin: string, requestingUrl?: string): boolean => (
            handlers.check!(asker(id), permission, origin, { requestingUrl })
        ),
        keepsDevice: (): boolean => handlers.device!(),
    };
}

/** A window held to what a game may be granted, until it is destroyed. */
function gameWindow(id: number) {
    const contents = Object.assign(new EventEmitter(), { id });
    holdToGamePermissions(contents as unknown as WebContents);
    return { emit: contents.emit.bind(contents), destroy: () => void contents.emit("destroyed") };
}

describe("what the browser grants a plugin's frame", () => {
    it("knows a plugin frame by its host, as an origin or as a document", () => {
        expect(isPluginFrameAddress(frameOrigin)).toBe(true);
        expect(isPluginFrameAddress(`${frameOrigin}/`)).toBe(true);
        expect(isPluginFrameAddress(`${frameOrigin}/frame.html`)).toBe(true);
        expect(isPluginFrameAddress(`${frameOrigin}/view.html`)).toBe(true);
        for (const other of [
            "app://windows/workspace/index.html",
            "app://plugins/com.example.demo/1.0.0/main.js",
            "file:///C:/Studio/dist/windows/workspace/index.html",
            // The same host on a scheme that is not Studio's.
            `https://${pluginFrameHost("com.example.demo")}/`,
            "null",
            "",
            undefined,
            null,
            "not an address",
        ]) {
            expect(isPluginFrameAddress(other), String(other)).toBe(false);
        }
    });

    it("grants a plugin frame nothing, and Studio's own pages what they were granted before", () => {
        const asked = { permission: "notifications", webContentsId: WORKSPACE };
        expect(decideSessionPermission({ ...asked, requestingOrigin: frameOrigin })).toBe(false);
        expect(decideSessionPermission({ ...asked, requestingUrl: `${frameOrigin}/frame.html` })).toBe(false);
        expect(decideSessionPermission({ ...asked, requestingOrigin: "null", requestingUrl: `${frameOrigin}/view.html` })).toBe(false);
        expect(decideSessionPermission({ ...asked, requestingOrigin: "app://windows", requestingUrl: "app://windows/workspace/index.html" })).toBe(true);
        expect(decideSessionPermission(asked)).toBe(true);
    });

    it("answers both of a session's questions, for every permission", () => {
        const session = installedSession();
        for (const permission of PERMISSIONS) {
            expect(session.requested(WORKSPACE, permission, `${frameOrigin}/frame.html`), permission).toBe(false);
            expect(session.checked(WORKSPACE, permission, frameOrigin), permission).toBe(false);
            expect(session.requested(WORKSPACE, permission, STUDIO_PAGE), permission).toBe(true);
            expect(session.checked(WORKSPACE, permission, "file:///", STUDIO_PAGE), permission).toBe(true);
        }
        // Not even where a game would be granted it: a frame is a plugin's in whichever window.
        expect(session.checked(null, "clipboard-sanitized-write", frameOrigin)).toBe(false);
    });
});

describe("what the browser grants a Dev Mode window", () => {
    it("grants it what a built game is granted, and takes nothing from the windows beside it", () => {
        const session = installedSession();
        const preview = gameWindow(DEV_MODE);
        for (const permission of PERMISSIONS) {
            const granted = isGamePermissionGranted(permission);
            expect(session.requested(DEV_MODE, permission, STUDIO_PAGE), permission).toBe(granted);
            expect(session.checked(DEV_MODE, permission, "file:///", STUDIO_PAGE), permission).toBe(granted);
            expect(session.requested(WORKSPACE, permission, STUDIO_PAGE), permission).toBe(true);
        }
        preview.destroy();
        expect(session.requested(DEV_MODE, "media", STUDIO_PAGE)).toBe(true);
    });

    it("answers a worker, which names no window, as a game's", () => {
        const session = installedSession();
        expect(session.checked(null, "notifications", "file:///")).toBe(false);
        expect(session.checked(null, "clipboard-sanitized-write", "file:///")).toBe(true);
    });

    it("lets no page keep a device, and picks no Bluetooth one", () => {
        expect(installedSession().keepsDevice()).toBe(false);
        const preview = gameWindow(DEV_MODE);
        const answer = vi.fn();
        const event = { preventDefault: vi.fn() };
        preview.emit("select-bluetooth-device", event, [{ deviceId: "a" }], answer);
        expect(event.preventDefault).toHaveBeenCalled();
        expect(answer).toHaveBeenCalledWith("");
        preview.destroy();
    });
});
