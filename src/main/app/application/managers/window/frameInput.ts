import type { Input, MouseInputEvent, WebFrameMain } from "electron";
import type { FrameInputNotice } from "@shared/types/frameInput";

/** As much of a window's contents as watching its input takes. */
export type FrameInputContents = {
    on(event: "before-mouse-event", listener: (event: unknown, mouse: Pick<MouseInputEvent, "type">) => void): unknown;
    on(event: "before-input-event", listener: (event: unknown, input: FrameInputKey) => void): unknown;
    readonly focusedFrame: Pick<WebFrameMain, "frameTreeNodeId"> | null;
    readonly mainFrame: Pick<WebFrameMain, "frameTreeNodeId">;
};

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
 */
export function watchFrameInput(contents: FrameInputContents, tell: (notice: FrameInputNotice) => void): void {
    contents.on("before-mouse-event", (_event, mouse) => {
        if (mouse.type === "mouseDown") {
            tell({ kind: "press" });
        }
    });
    contents.on("before-input-event", (_event, input) => {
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

function focusIsInsideFrame(contents: FrameInputContents): boolean {
    try {
        const focused = contents.focusedFrame;
        return focused !== null && focused.frameTreeNodeId !== contents.mainFrame.frameTreeNodeId;
    } catch {
        // A frame that went away between the key and the question: nobody's key any more.
        return false;
    }
}
