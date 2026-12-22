import { describe, expect, it } from "vitest";
import type { Session } from "electron";
import { pluginFrameHost } from "../protocol/pluginFrame";
import { decideSessionPermission, guardSessionPermissions, isPluginFrameAddress } from "./sessionPermissions";

const frameOrigin = `app://${pluginFrameHost("com.example.demo")}`;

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

    it("grants a plugin frame nothing, and everyone else what they were granted before", () => {
        expect(decideSessionPermission({ requestingOrigin: frameOrigin })).toBe(false);
        expect(decideSessionPermission({ requestingUrl: `${frameOrigin}/frame.html` })).toBe(false);
        expect(decideSessionPermission({ requestingOrigin: "null", requestingUrl: `${frameOrigin}/view.html` })).toBe(false);
        expect(decideSessionPermission({ requestingOrigin: "app://windows", requestingUrl: "app://windows/workspace/index.html" })).toBe(true);
        expect(decideSessionPermission({ requestingUrl: "nlgame://runtime/index.html" })).toBe(true);
        expect(decideSessionPermission({})).toBe(true);
    });

    it("answers both of a session's questions, for every permission", () => {
        type Request = (wc: null, permission: string, callback: (granted: boolean) => void, details: { requestingUrl: string }) => void;
        type Check = (wc: null, permission: string, requestingOrigin: string, details: { requestingUrl?: string }) => boolean;
        const installed: { request?: Request; check?: Check } = {};
        guardSessionPermissions({
            setPermissionRequestHandler: (handler: Request) => void (installed.request = handler),
            setPermissionCheckHandler: (handler: Check) => void (installed.check = handler),
        } as unknown as Session);

        const requested = (permission: string, requestingUrl: string): boolean => {
            let granted: boolean | undefined;
            installed.request!(null, permission, answer => void (granted = answer), { requestingUrl });
            return granted!;
        };
        for (const permission of ["notifications", "clipboard-read", "clipboard-sanitized-write", "media", "pointerLock", "fullscreen", "geolocation", "midi", "something-new"]) {
            expect(requested(permission, `${frameOrigin}/frame.html`), permission).toBe(false);
            expect(installed.check!(null, permission, frameOrigin, {}), permission).toBe(false);
            expect(requested(permission, "app://windows/workspace/index.html"), permission).toBe(true);
            expect(installed.check!(null, permission, "app://windows", { requestingUrl: "app://windows/workspace/index.html" }), permission).toBe(true);
        }
    });
});
