/**
 * What the browser may grant the page a game runs in.
 *
 * An Electron session with no permission handlers grants everything it is asked for, without asking
 * anybody: a script in a game could turn on the camera, listen to the microphone, read where the
 * player is or put up notifications, and nobody would see it happen. So the list is of what is
 * granted, and everything not on it is refused - the camera and the microphone, location,
 * notifications, MIDI, USB, HID, serial and Bluetooth devices, capturing the screen, reading the
 * clipboard - along with whatever a later Chromium adds.
 *
 * One list for every window a game runs in: Dev Mode's (`sessionPermissions.ts` in Studio's main
 * process) and the built game's (`src/runtime/main`), so a game is never allowed something while it
 * is being made that it is refused once it is published.
 *
 * Not permissions, and so not decided here: playing sound, reading gamepads, the game window's own
 * fullscreen (the main process does it), opening a link through Studio's own external-link path.
 */

/**
 * The permissions a game has a use for, each with who uses it. Names are Electron's.
 *
 * - `fullscreen`: the engine's `LiveGame.requestFullScreen`, and the fullscreen button of a
 *   `<video controls>`.
 * - `clipboard-sanitized-write`: Copy on the crash screens, Dev Mode's and the game's own.
 * - `pointerLock`: nothing of Studio's, but an author's script may have a scene the mouse turns. It
 *   tells the game nothing about the player, and Escape lets go of it.
 */
const GAME_PERMISSIONS: ReadonlySet<string> = new Set([
    "fullscreen",
    "clipboard-sanitized-write",
    "pointerLock",
]);

/** Whether a page a game runs in is granted `permission`, asked for or merely checked. */
export function isGamePermissionGranted(permission: string): boolean {
    return GAME_PERMISSIONS.has(permission);
}

/** The part of a session {@link installGameSessionPermissions} needs, so it runs without Electron. */
export interface GamePermissionSession {
    setPermissionRequestHandler(
        handler: (webContents: unknown, permission: string, callback: (granted: boolean) => void) => void,
    ): void;
    setPermissionCheckHandler(handler: (webContents: unknown, permission: string) => boolean): void;
    setDevicePermissionHandler(handler: () => boolean): void;
}

/** The part of a window's `webContents` {@link refuseBluetoothDevices} needs. */
export interface GamePermissionContents {
    on(
        event: "select-bluetooth-device",
        listener: (event: { preventDefault(): void }, devices: unknown, callback: (deviceId: string) => void) => void,
    ): unknown;
}

/**
 * Hold a session only a game's window uses to the list above: what a page asks for, what it checks
 * it already has, and the USB, HID and serial devices it could otherwise keep hold of.
 *
 * Screen capture needs nothing of its own. It is a permission like the rest, and a session with no
 * `setDisplayMediaRequestHandler` has no screen to hand over either.
 */
export function installGameSessionPermissions(session: GamePermissionSession): void {
    session.setPermissionRequestHandler((_webContents, permission, callback) => {
        callback(isGamePermissionGranted(permission));
    });
    session.setPermissionCheckHandler((_webContents, permission) => isGamePermissionGranted(permission));
    session.setDevicePermissionHandler(() => false);
}

/**
 * Refuse a page's `navigator.bluetooth.requestDevice()`.
 *
 * Bluetooth is the one device Electron asks no permission handler about. It asks the window to pick
 * from what it found, and with nobody picking may take the first match, so the answer is given here:
 * none.
 */
export function refuseBluetoothDevices(contents: GamePermissionContents): void {
    contents.on("select-bluetooth-device", (event, _devices, callback) => {
        event.preventDefault();
        callback("");
    });
}
