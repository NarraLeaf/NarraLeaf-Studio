// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAuthorInput } from "./authorInput";
import {
    CODE_FRAMES_ATTRIBUTE,
    DRAWN_FRAME_ATTRIBUTE,
    FRAME_FOCUS_AT_WILL,
    frameFocusIsHeld,
    returnFocusFromUnseenFrames,
} from "./frameFocus";

/**
 * A page of its own for each test: the watch is set once for a document, as it is in Studio.
 * What a frame's script does cannot be played here - a browser moves the focus, and the page
 * only hears of it - so each test puts focus where the frame's script would have and then gives
 * the page the sign it would have had.
 */
function page() {
    // A window and a document of their own: a frame of the test's page.
    const holder = document.createElement("iframe");
    document.body.appendChild(holder);
    const view = holder.contentWindow as Window & typeof globalThis;
    const doc = view.document;
    // Not one of jsdom's: it only says so, loudly.
    const windowFocused = vi.fn();
    view.focus = windowFocused;
    const field = doc.createElement("input");
    doc.body.appendChild(field);
    const codeFrames = doc.createElement("div");
    codeFrames.setAttribute(CODE_FRAMES_ATTRIBUTE, "");
    const code = doc.createElement("iframe");
    codeFrames.appendChild(code);
    doc.body.appendChild(codeFrames);
    const drawn = (onScreen: boolean) => {
        const frame = doc.createElement("iframe");
        frame.setAttribute(DRAWN_FRAME_ATTRIBUTE, "");
        // jsdom lays nothing out: every element reads as having no boxes unless told otherwise.
        frame.getClientRects = () => (onScreen ? [{}] : []) as unknown as DOMRectList;
        doc.body.appendChild(frame);
        return frame;
    };
    const input = createAuthorInput();
    returnFocusFromUnseenFrames(doc, input);
    /** Once everything the page put off until the event was over has run. */
    const settled = () => new Promise<void>(resolve => void view.setTimeout(resolve, 0));
    /** The page's window hears that focus has left it for a frame. */
    const blurred = () => void view.dispatchEvent(new view.Event("blur"));
    /** Focus moved from the page into a frame, and the page has had time to look. */
    const taken = async (frame: HTMLIFrameElement) => {
        frame.focus();
        blurred();
        await settled();
    };
    /**
     * Focus went into a frame with the page told nothing: what the page hears when it moves there
     * from another frame, which is nothing at all.
     */
    const quietly = (frame: HTMLIFrameElement) => {
        const hush = (event: Event): void => event.stopImmediatePropagation();
        view.addEventListener("focusin", hush, true);
        view.addEventListener("focusout", hush, true);
        frame.focus();
        view.removeEventListener("focusin", hush, true);
        view.removeEventListener("focusout", hush, true);
    };
    /** The author put focus in something of the page's own. */
    const author = async (element: HTMLElement) => {
        element.focus();
        await settled();
    };
    return { doc, field, code, drawn, input, taken, quietly, author, settled, blurred, windowFocused };
}

const key = { kind: "key", key: "a", code: "KeyA", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, repeat: false } as const;

describe("what a plugin's frame is told of moving the keyboard's focus", () => {
    it("lets one kind do so at any time, in the words Chromium reads: the frame at the address it was made for", () => {
        expect(FRAME_FOCUS_AT_WILL).toBe("focus-without-user-activation 'src'");
    });

    it("knows whether a frame of a plugin's origin, with nothing said for it, is held back in this window", () => {
        const ORIGIN = "app://pf-0123456789abcdef0123456789abcdef";
        const page = (features: string[], allowed: (origin: string) => boolean) => {
            const asked: Array<[string, string | undefined]> = [];
            const doc = { featurePolicy: { features: () => features, allowsFeature: (feature: string, origin?: string) => (asked.push([feature, origin]), allowed(String(origin))) } };
            return { doc: doc as unknown as Document, asked };
        };
        const held = page(["fullscreen", "focus-without-user-activation"], () => false);
        expect(frameFocusIsHeld(held.doc, ORIGIN)).toBe(true);
        // Asked of the plugin's origin, not of the page's own - which is always let.
        expect(held.asked).toEqual([["focus-without-user-activation", ORIGIN]]);
        // The window was started without the feature, or Chromium has none by this name any more:
        // it answers "not allowed" for a name it does not know, which must not read as held.
        expect(frameFocusIsHeld(page(["fullscreen"], () => false).doc, ORIGIN)).toBe(false);
        // Or it has the feature and lets any frame do as it likes unless told otherwise.
        expect(frameFocusIsHeld(page(["focus-without-user-activation"], () => true).doc, ORIGIN)).toBe(false);
        expect(frameFocusIsHeld({} as Document, ORIGIN)).toBe(false);
        expect(frameFocusIsHeld({ featurePolicy: { features: () => { throw new Error("gone"); } } } as unknown as Document, ORIGIN)).toBe(false);
    });
});

describe("focus held by a plugin's frame that shows nothing", () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it("goes back to what the author was typing in when the frame a plugin's code runs in takes it", async () => {
        const { doc, field, code, taken, author } = page();
        await author(field);
        await taken(code);
        expect(doc.activeElement).toBe(field);
    });

    it("is not taken back inside the event that told of it", async () => {
        // A browser in the middle of moving focus between frames does not start again: taken back
        // there, the page's field reads as focused while the keyboard stays with the frame.
        const { doc, field, code, author, settled, blurred } = page();
        await author(field);
        code.focus();
        blurred();
        expect(doc.activeElement).toBe(code);
        await settled();
        expect(doc.activeElement).toBe(field);
    });

    it("goes back from a view that is put away, and stays in one that is on screen", async () => {
        const { doc, field, drawn, taken, author } = page();
        const putAway = drawn(false);
        const shown = drawn(true);
        await author(field);
        await taken(putAway);
        expect(doc.activeElement).toBe(field);
        // Where the author pressed, or where a plugin they were just using put it: its own to hold.
        await taken(shown);
        expect(doc.activeElement).toBe(shown);
    });

    it("goes back to the view the author was in when focus moved from frame to frame", async () => {
        // The page hears nothing of that move. The next key tells it: one the main process kept
        // from the frame a plugin's code runs in, or one that went down in a view that is put away.
        const { doc, code, drawn, input, taken, quietly, settled } = page();
        const shown = drawn(true);
        const putAway = drawn(false);
        await taken(shown);
        quietly(code);
        await settled();
        expect(doc.activeElement).toBe(code);
        input.tell({ kind: "withheld" });
        expect(doc.activeElement).toBe(shown);
        await settled();

        quietly(putAway);
        expect(doc.activeElement).toBe(putAway);
        input.tell(key);
        expect(doc.activeElement).toBe(shown);
    });

    it("looks again after a press, which may have been what moved it", async () => {
        const { doc, field, code, input, quietly, author, settled } = page();
        await author(field);
        quietly(code);
        await settled();
        expect(doc.activeElement).toBe(code);
        input.tell({ kind: "press" });
        // Not before the press has moved what it moves.
        expect(doc.activeElement).toBe(code);
        await settled();
        expect(doc.activeElement).toBe(field);
    });

    it("leaves the frame for nothing when there is nothing to go back to", async () => {
        const { doc, field, code, taken, author, settled, blurred, windowFocused } = page();
        // The author had been in a field and then left it for nothing in particular: focus goes
        // back to nothing, not to the field they left.
        await author(field);
        field.blur();
        blurred();
        await settled();
        expect(windowFocused).not.toHaveBeenCalled();
        await taken(code);
        expect(doc.activeElement).toBe(doc.body);
        // The keyboard with it: out of the frame's document and back in the page's.
        expect(windowFocused).toHaveBeenCalled();

        // And when what held it has gone from the page since.
        await author(field);
        code.focus();
        field.remove();
        blurred();
        await settled();
        expect(doc.activeElement).toBe(doc.body);
    });

    it("leaves alone a frame that is not a plugin's", async () => {
        const { doc, field, taken, author } = page();
        const other = doc.createElement("iframe");
        doc.body.appendChild(other);
        await author(field);
        await taken(other);
        expect(doc.activeElement).toBe(other);
    });

    it("is watched for once in a page, however many plugins it holds", async () => {
        const { doc, field, code, input, taken, author } = page();
        const heard = vi.spyOn(input, "onWithheld");
        returnFocusFromUnseenFrames(doc, input);
        returnFocusFromUnseenFrames(doc, input);
        expect(heard).not.toHaveBeenCalled();
        await author(field);
        await taken(code);
        expect(doc.activeElement).toBe(field);
    });
});
