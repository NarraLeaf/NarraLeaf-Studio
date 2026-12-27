/**
 * What the main process tells a window's page it saw the author do, for input the page itself
 * cannot see.
 *
 * A page hears nothing of what happens inside a frame of another origin: not a press, not a key.
 * The frame could say so itself, and for a plugin's frame that is the plugin saying the author
 * did something - which is exactly what a plugin would say to be let do what only the author's
 * hand should allow. The main process sees input before any page or frame does, and nothing
 * running in a page can make it see input that was not there.
 *
 * Neither notice says where: the page works that out from what only it knows and no frame can
 * change - which of its frames the pointer is in, and which of them holds focus.
 */
export type FrameInputNotice =
    /** A pointer button went down somewhere in the window. */
    | { kind: "press" }
    /** A key went down while focus was inside a frame of the page, not in the page itself. */
    | {
        kind: "key";
        key: string;
        code: string;
        ctrlKey: boolean;
        shiftKey: boolean;
        altKey: boolean;
        metaKey: boolean;
        repeat: boolean;
    }
    /**
     * A key went down while focus was in a frame that shows nothing - the one a plugin's code runs
     * in - and was not delivered to it. The page is told so that it can take the focus back.
     */
    | { kind: "withheld" };
