/**
 * What the author really did in this window that Studio's page could not see for itself.
 *
 * A press or a key inside a plugin's view never reaches the page: a view is a frame of another
 * origin. The main process sees all input before any frame does and reports it here
 * (`FrameInputNotice`); nothing a frame runs can add to what it reports. Everything that asks
 * "did the author just do something in this plugin's view" is answered from this and from what
 * only the page knows - which of its frames the pointer is in, which holds focus - and never
 * from what the plugin's frame says about itself.
 */

import { getInterface } from "@/lib/app/bridge";
import type { FrameInputNotice } from "@shared/types/frameInput";
import type { RealmViewKey } from "./protocol";

export type AuthorInput = {
    /** A pointer button went down somewhere in the window, in the page or in a frame. */
    onPress(listener: () => void): () => void;
    /** A key went down while focus was inside a frame of the page. */
    onKey(listener: (key: RealmViewKey) => void): () => void;
    /**
     * The author pressed Tab with focus in Studio's own page, and focus has gone where that took
     * it - into a frame, perhaps. The one way the keyboard carries focus into a frame.
     */
    onTab(listener: () => void): () => void;
    /**
     * A key went down with focus in a frame that shows nothing, and was kept from it. Focus is
     * somewhere the author did not put it.
     */
    onWithheld(listener: () => void): () => void;
};

/** An {@link AuthorInput} fed by hand: for the window's own one below, and for tests. */
export function createAuthorInput(): AuthorInput & { tell(notice: FrameInputNotice): void; tabbed(): void } {
    const presses = new Set<() => void>();
    const keys = new Set<(key: RealmViewKey) => void>();
    const tabs = new Set<() => void>();
    const withheld = new Set<() => void>();
    return {
        onWithheld: listener => {
            withheld.add(listener);
            return () => void withheld.delete(listener);
        },
        onTab: listener => {
            tabs.add(listener);
            return () => void tabs.delete(listener);
        },
        tabbed: () => {
            for (const listener of [...tabs]) {
                listener();
            }
        },
        onPress: listener => {
            presses.add(listener);
            return () => void presses.delete(listener);
        },
        onKey: listener => {
            keys.add(listener);
            return () => void keys.delete(listener);
        },
        tell: notice => {
            if (notice.kind === "press") {
                for (const listener of [...presses]) {
                    listener();
                }
                return;
            }
            if (notice.kind === "withheld") {
                for (const listener of [...withheld]) {
                    listener();
                }
                return;
            }
            const { kind: _kind, ...key } = notice;
            for (const listener of [...keys]) {
                listener(key);
            }
        },
    };
}

let ofWindow: AuthorInput | null = null;

/** What the main process reports for this window. Listened for once, however many plugins ask. */
export function windowAuthorInput(): AuthorInput {
    if (ofWindow) {
        return ofWindow;
    }
    const input = createAuthorInput();
    try {
        getInterface().plugins.onFrameInput(notice => input.tell(notice));
    } catch {
        // No main process to hear from (a test, a page opened on its own): nothing is ever
        // reported, so nothing a plugin's frame claims is ever borne out.
    }
    if (typeof window !== "undefined") {
        // Only a key the browser itself delivered: one made by script - Studio's own repeating of
        // a key pressed inside a frame included - moves no focus and says nothing here.
        window.addEventListener("keydown", event => {
            if (event.isTrusted && event.key === "Tab") {
                // Focus moves once the key has been handled.
                setTimeout(() => input.tabbed(), 0);
            }
        }, true);
    }
    ofWindow = input;
    return input;
}
