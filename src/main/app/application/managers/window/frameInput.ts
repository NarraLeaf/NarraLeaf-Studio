import type { Input, MouseInputEvent, WebFrameMain } from "electron";
import type { FrameInputNotice } from "@shared/types/frameInput";
import { PLUGIN_FRAME_DOCUMENT_PATH, isPluginFrameHost } from "../protocol/pluginFrame";

/** As much of a frame as telling whose it is takes. */
type FocusedFrame = Pick<WebFrameMain, "frameTreeNodeId"> & { readonly url?: string; readonly parent?: FocusedFrame | null };

/** As much of a window's contents as watching its input takes. */
export type FrameInputContents = {
    on(event: "before-mouse-event", listener: (event: unknown, mouse: Pick<MouseInputEvent, "type">) => void): unknown;
    on(event: "before-input-event", listener: (event: FrameInputEvent, input: FrameInputKey) => void): unknown;
    readonly focusedFrame: FocusedFrame | null;
    readonly mainFrame: Pick<WebFrameMain, "frameTreeNodeId">;
};

type FrameInputEvent = { preventDefault(): void };

type FrameInputKey = Pick<Input, "type" | "key" | "code" | "control" | "shift" | "alt" | "meta" | "isAutoRepeat">;

/**
 * Tell a window's page of the input it cannot see: what the author does inside a frame of
 * another origin. See `FrameInputNotice` for why this is not left to the frame to report.
 *
 * Both events are raised by Chromium as input arrives from the system, before it is handed to
 * whichever page or frame it is for - frames in other processes included (measured on Electron
 * 38: a key pressed with focus inside such a frame raises `before-input-event` with that frame
 * as `focusedFrame`, and a press inside one raises `before-mouse-event`). Script cannot raise
 * either.
 *
 * A key typed into the page itself is not told: the page heard it. A press is always told,
 * because nothing here says which frame it landed in - the pointer's place in the event is in
 * the coordinates of whatever it was routed to.
 *
 * One key is not delivered at all: one that would go to the frame a plugin's code runs in. That
 * frame shows nothing and nobody types into it; see {@link focusIsInCodeFrame}. The page is told
 * only that there was one.
 */
export function watchFrameInput(contents: FrameInputContents, tell: (notice: FrameInputNotice) => void): void {
    contents.on("before-mouse-event", (_event, mouse) => {
        if (mouse.type === "mouseDown") {
            tell({ kind: "press" });
        }
    });
    contents.on("before-input-event", (event, input) => {
        if (focusIsInCodeFrame(contents)) {
            // Stopped here, before any frame is handed it - the key's release included.
            event.preventDefault();
            if (input.type === "keyDown") {
                tell({ kind: "withheld" });
            }
            return;
        }
        if (input.type !== "keyDown" || !focusIsInsideFrame(contents)) {
            return;
        }
        tell({
            kind: "key",
            key: String(input.key),
            code: String(input.code),
            ctrlKey: input.control === true,
            shiftKey: input.shift === true,
            altKey: input.alt === true,
            metaKey: input.meta === true,
            repeat: input.isAutoRepeat === true,
        });
    });
}

/**
 * Whether focus is in the frame a plugin's code runs in, or in anything nested inside that frame.
 *
 * That frame is one pixel, clear, behind everything: there is nothing in it for the author to
 * type into, so a key that would be delivered there is a key the author meant for something
 * else. Studio's page takes the focus back as soon as it hears of it (`hiddenFrameFocus.ts` in
 * the renderer); that is a moment later, and this is what keeps a key pressed in that moment
 * from arriving.
 *
 * Told by the address of the frame Studio itself made - the one directly under the page - because
 * what is nested inside it has whatever address the plugin gave it.
 */
function focusIsInCodeFrame(contents: FrameInputContents): boolean {
    try {
        let frame = contents.focusedFrame;
        const main = contents.mainFrame.frameTreeNodeId;
        if (frame === null || frame.frameTreeNodeId === main) {
            return false;
        }
        for (let parent = frame.parent; parent && parent.frameTreeNodeId !== main; parent = frame.parent) {
            frame = parent;
        }
        const url = new URL(String(frame.url));
        return isPluginFrameHost(url.hostname) && url.pathname === PLUGIN_FRAME_DOCUMENT_PATH;
    } catch {
        // A frame that went away, or one with no address to read: not that frame.
        return false;
    }
}

function focusIsInsideFrame(contents: FrameInputContents): boolean {
    try {
        const focused = contents.focusedFrame;
        return focused !== null && focused.frameTreeNodeId !== contents.mainFrame.frameTreeNodeId;
    } catch {
        // A frame that went away between the key and the question: nobody's key any more.
        return false;
    }
}
