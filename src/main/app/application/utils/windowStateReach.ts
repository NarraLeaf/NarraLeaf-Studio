import { PREVIEW_READABLE_STATE_KEYS } from "@shared/constants/settingsScopes";
import { blueprintBreakpointsStateKey, parseBlueprintBreakpointTable } from "@shared/types/blueprint/breakpoints";
import { WindowAppType } from "@shared/types/window";
import type { AppWindow } from "../managers/window/appWindow";
import { windowProjectPath } from "./windowProject";

/**
 * Which of Studio's stored settings a window reaches.
 *
 * Every Studio window reads and writes the one global store, and for a window whose page is
 * Studio's alone that is as it should be. A Dev Mode window's page also runs the game, and the
 * store is not the game's: it holds where updates and downloads come from, which servers this
 * installation is signed in to, the list of every project opened here. A preview shows eight of
 * those settings - how Studio's frame around the game is drawn and worded - and keeps one thing
 * of its own there, the breakpoints of the project it is a preview of. That is its whole reach.
 */

/** The key holding the breakpoints of the project a preview is of, or null if it names none. */
function previewBreakpointsKey(window: AppWindow): string | null {
    const projectPath = windowProjectPath(window);
    return projectPath === null ? null : blueprintBreakpointsStateKey(projectPath);
}

/** Whether `window` is told the value of `key`: when it asks, and when the value changes. */
export function windowReadsStateKey(window: AppWindow, key: string): boolean {
    if (window.getWindowType() !== WindowAppType.DevMode) {
        return true;
    }
    return PREVIEW_READABLE_STATE_KEYS.includes(key) || key === previewBreakpointsKey(window);
}

/**
 * The open windows that hear `key` has changed: the ones that would be told its value if they
 * asked. The broadcast carries the value, so it reaches exactly as far as a read does.
 */
export function windowsToldOfState<W extends AppWindow>(windows: readonly W[], key: string): W[] {
    return windows.filter(window => !window.isClosed() && windowReadsStateKey(window, key));
}

/** Whether `window` may set `key`. A preview sets its own project's breakpoints and nothing else. */
export function windowWritesStateKey(window: AppWindow, key: string): boolean {
    if (window.getWindowType() !== WindowAppType.DevMode) {
        return true;
    }
    return key === previewBreakpointsKey(window);
}

/**
 * The value a window's write stores.
 *
 * A preview's one writable key holds a breakpoint table, and what it sends is stored as the table
 * it parses to - the reading the workspace's debugger would give it anyway - so the store never
 * holds something else under that name because a page put it there.
 */
export function stateValueAsWritten(window: AppWindow, value: unknown): unknown {
    return window.getWindowType() === WindowAppType.DevMode ? parseBlueprintBreakpointTable(value) : value;
}
