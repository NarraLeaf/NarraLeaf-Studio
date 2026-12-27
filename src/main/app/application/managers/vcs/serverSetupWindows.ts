/**
 * Which windows add a server to this installation and sign in to one.
 *
 * # Why the window is asked about
 *
 * Reaching an address, signing in there and storing the result are requests that name where to go:
 * an address to probe, an endpoint to open in the browser, an endpoint to hand a password to. None
 * of them takes a project, so nothing in `windowProject.ts` bounds them, and every window can send
 * an IPC message whatever its interface does. Left open, a window that renders something a project
 * supplied - Dev Mode runs the project's own scripts - could start a sign-in against an address of
 * its choosing, collect the token of one a person was in the middle of, or have this machine reach
 * any host and write that host's certificate to disk.
 *
 * # The three that do
 *
 * The dialog that adds a server (`AddServerModal`) is mounted in exactly three places, and those
 * are the three kinds of window listed here:
 *
 *  - **the launcher** - its Servers tab, and the Team step of first-run setup;
 *  - **Settings** - the Servers panel;
 *  - **a workspace** - the Team panel, for a project pointed at a server this machine has no
 *    account on. Signing in from there is also that project's answer to the sign-in question.
 *
 * Every other kind - Dev Mode, the project wizard, the prompts, the raw window - asks for none of
 * this, so none is given it. The refusal is the one the Team channels already give a window that
 * does not speak to servers (`window/server-off-limits`), and the IPC registry reports it the same
 * way.
 *
 * A workspace still renders its project, so this is a narrowing and not a wall: what each of these
 * requests may do once it is let through is bounded where it is carried out - which addresses a
 * sign-in will open (`signInPageAt`), which certificate an authority install will accept
 * (`VcsManager.trustAuthority`).
 *
 * # The two that manage them
 *
 * Taking a server off this machine and asking one what it is now are narrower again. They are done
 * where the servers are listed with no project behind the list - **the launcher** (its Servers tab,
 * and the Team step of first-run setup) and **Settings** (the Servers panel) - and nowhere else: a
 * workspace adds a server from its Team panel and manages none. Forgetting a server deletes the
 * sign-in and every project's answer about it, so it is not given to a window that renders a
 * project, whichever project that is.
 */
import { WINDOW_SERVER_OFF_LIMITS_CODE, WindowAppType } from "@shared/types/window";

import type { AppWindow } from "../window/appWindow";

/** The kinds of window in which a person adds a server or signs in to one. */
const SERVER_SETUP_WINDOWS: ReadonlySet<WindowAppType> = new Set<WindowAppType>([
    WindowAppType.Launcher,
    WindowAppType.Settings,
    WindowAppType.Workspace,
]);

/** The kinds of window in which a person takes a server off this machine or brings its record up to date. */
const SERVER_MANAGEMENT_WINDOWS: ReadonlySet<WindowAppType> = new Set<WindowAppType>([
    WindowAppType.Launcher,
    WindowAppType.Settings,
]);

/** Whether a window of this kind adds servers and signs in to them. */
export function isServerSetupWindow(windowType: WindowAppType): boolean {
    return SERVER_SETUP_WINDOWS.has(windowType);
}

/**
 * A request to reach or sign in to a server, from a window of a kind that never makes one.
 *
 * The code travels through `IPCHandler.failed`; the sentence is for the log.
 */
export class ServerSetupRefusedError extends Error {
    readonly code = WINDOW_SERVER_OFF_LIMITS_CODE;

    constructor(request: string) {
        super(`This window does not add, manage or sign in to servers, so ${request} was not carried out.`);
    }
}

/**
 * Let a request through only from a window that adds servers.
 *
 * @throws ServerSetupRefusedError for any other kind of window.
 */
export function requireServerSetupWindow(window: Pick<AppWindow, "getWindowType">, request: string): void {
    if (!isServerSetupWindow(window.getWindowType())) {
        throw new ServerSetupRefusedError(request);
    }
}

/** Whether a window of this kind manages the servers this installation knows. */
export function isServerManagementWindow(windowType: WindowAppType): boolean {
    return SERVER_MANAGEMENT_WINDOWS.has(windowType);
}

/**
 * Let a request through only from a window that manages servers: the launcher or Settings.
 *
 * @throws ServerSetupRefusedError for any other kind of window, a workspace included.
 */
export function requireServerManagementWindow(window: Pick<AppWindow, "getWindowType">, request: string): void {
    if (!isServerManagementWindow(window.getWindowType())) {
        throw new ServerSetupRefusedError(request);
    }
}
