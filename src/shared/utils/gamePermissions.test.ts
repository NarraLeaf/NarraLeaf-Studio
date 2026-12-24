import { describe, expect, it, vi } from "vitest";
import {
    installGameSessionPermissions,
    isGamePermissionGranted,
    refuseBluetoothDevices,
    type GamePermissionContents,
    type GamePermissionSession,
} from "./gamePermissions";

/** Every permission Electron 38 names, in either handler, that a game has no use for. */
const REFUSED = [
    "media", "display-capture", "geolocation", "notifications", "midi", "midiSysex", "idle-detection",
    "usb", "hid", "serial", "clipboard-read", "deprecated-sync-clipboard-read", "speaker-selection",
    "window-management", "keyboardLock", "mediaKeySystem", "openExternal", "fileSystem",
    "storage-access", "top-level-storage-access", "unknown", "something-new",
];

type Handlers = {
    request: Parameters<GamePermissionSession["setPermissionRequestHandler"]>[0];
    check: Parameters<GamePermissionSession["setPermissionCheckHandler"]>[0];
    device: Parameters<GamePermissionSession["setDevicePermissionHandler"]>[0];
};

function installed(): Handlers {
    const handlers: Partial<Handlers> = {};
    installGameSessionPermissions({
        setPermissionRequestHandler: handler => void (handlers.request = handler),
        setPermissionCheckHandler: handler => void (handlers.check = handler),
        setDevicePermissionHandler: handler => void (handlers.device = handler),
    });
    return handlers as Handlers;
}

describe("what the browser grants a game", () => {
    it("grants fullscreen, writing the clipboard and pointer lock, and nothing else", () => {
        expect(isGamePermissionGranted("fullscreen")).toBe(true);
        expect(isGamePermissionGranted("clipboard-sanitized-write")).toBe(true);
        expect(isGamePermissionGranted("pointerLock")).toBe(true);
        for (const permission of REFUSED) {
            expect(isGamePermissionGranted(permission), permission).toBe(false);
        }
    });

    it("answers a request and a check alike, and lets a page keep no device", () => {
        const { request, check, device } = installed();
        const requested = (permission: string): boolean => {
            const answer = vi.fn();
            request(null, permission, answer);
            expect(answer).toHaveBeenCalledTimes(1);
            return answer.mock.calls[0][0] as boolean;
        };
        for (const permission of [...REFUSED, "fullscreen", "clipboard-sanitized-write", "pointerLock"]) {
            expect(requested(permission), permission).toBe(isGamePermissionGranted(permission));
            expect(check(null, permission), permission).toBe(isGamePermissionGranted(permission));
        }
        expect(device()).toBe(false);
    });

    it("picks no Bluetooth device, and stops the window picking one by itself", () => {
        let listener: Parameters<GamePermissionContents["on"]>[1] | undefined;
        refuseBluetoothDevices({ on: (_event, added) => void (listener = added) });
        const event = { preventDefault: vi.fn() };
        const callback = vi.fn();
        listener!(event, [{ deviceId: "a", deviceName: "Headset" }], callback);
        expect(event.preventDefault).toHaveBeenCalledTimes(1);
        expect(callback).toHaveBeenCalledWith("");
    });
});
