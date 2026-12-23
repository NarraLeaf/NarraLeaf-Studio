import type { WebPreferences } from "electron";

/**
 * The Chromium feature a window that holds plugins' frames is run with.
 *
 * A frame inside a page can call `focus()` like any other document, and the keyboard goes where
 * focus is: with nothing done about it, a plugin's frame takes the keyboard whenever it likes and
 * whatever the author types next is typed into the plugin (measured on Electron 38, for a frame of
 * another origin in another process - the frame being hidden, of no size or `inert` changes
 * nothing).
 *
 * With this feature on, a frame of another origin may move focus by script only for a few seconds
 * after the author pressed or typed in a frame of that origin, unless the page that made the
 * frame says it may (`allow="focus-without-user-activation"`). The page's own document is not
 * held to it, and neither is focus that a press or the Tab key carries. Studio's page makes no
 * frame but a plugin's, so nothing of Studio's own is changed by it; see `frameFocus.ts` in the
 * renderer for which of a plugin's frames are told they may.
 *
 * It is a feature Chromium ships switched off. Studio's page checks on start that it took
 * (`frameFocus.ts` again) and says so in the log if an Electron upgrade ever drops it.
 */
export const FRAME_FOCUS_BLINK_FEATURE = "BlockingFocusWithoutUserActivation";

/** `preferences`, for a window that holds plugins' frames. */
export function withFrameFocusHeld(preferences: WebPreferences = {}): WebPreferences {
    const features = new Set((preferences.enableBlinkFeatures ?? "").split(",").map(feature => feature.trim()).filter(Boolean));
    features.add(FRAME_FOCUS_BLINK_FEATURE);
    return { ...preferences, enableBlinkFeatures: [...features].join(",") };
}
