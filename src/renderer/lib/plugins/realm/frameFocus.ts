/**
 * Which of a plugin's frames may move the keyboard's focus by script, and what Studio's page does
 * when one that shows nothing has it.
 *
 * The keyboard goes where focus is, and a frame can call `focus()` like any document. Left alone,
 * a plugin's frame takes the keyboard with the author's hands on something else, and what they
 * type next is typed into the plugin. The window is run so that a frame cannot
 * (`frameFocus.ts` in the main process): script in a frame of another origin moves focus only for
 * a few seconds after the author pressed or typed in a frame of that plugin's, unless the frame's
 * `allow` says it may at any time. A press and the Tab key carry focus into a frame as they
 * always did.
 *
 * Every frame Studio makes for a plugin is of another origin than the page, so each is held to
 * that by saying nothing: the frame its code runs in, every view it draws in, and the contents of
 * a dialog the plugin put up unasked. (Saying so outright - `'none'` - changes nothing and has
 * Chromium write a line to the console for every frame made.) One kind says otherwise, with
 * {@link FRAME_FOCUS_AT_WILL}: the contents of a dialog the author asked for. A dialog is new
 * when it opens; nobody has pressed anything in it yet, and without this a field the plugin wants
 * focused in it would not be.
 *
 * What that leaves is the few seconds after the author used the plugin. In them a plugin can
 * move focus to a view of its own, which is what it is for; it can also move it to a frame that
 * shows nothing - the one its code runs in, a view the author has put away. Nobody types into
 * those. {@link returnFocusFromUnseenFrames} hands focus back as soon as the page hears of it.
 */

import { windowAuthorInput, type AuthorInput } from "./authorInput";

const FEATURE = "focus-without-user-activation";

/** For a frame's `allow`: its script may move focus at any time. For what the author asked to have opened. */
export const FRAME_FOCUS_AT_WILL = `${FEATURE} 'src'`;

/** Marks the element whose frames run plugins' code and are never shown. */
export const CODE_FRAMES_ATTRIBUTE = "data-nl-plugin-code-frames";
/** Marks a frame a plugin draws in, so one that is not on screen can be told from any other frame. */
export const DRAWN_FRAME_ATTRIBUTE = "data-nl-plugin-drawn-frame";

type FeaturePolicy = { features?(): string[]; allowsFeature?(feature: string, origin?: string): boolean };

/**
 * Whether a frame of this origin, made in this page with nothing said in its `allow`, is held to
 * the rule above. False when the window was started without the feature, when the Chromium under
 * it no longer has one by this name, or when it has come to let such a frame do as it likes.
 */
export function frameFocusIsHeld(doc: Document, origin: string): boolean {
    try {
        const policy = (doc as Document & { featurePolicy?: FeaturePolicy }).featurePolicy;
        return policy?.features?.().includes(FEATURE) === true && policy.allowsFeature?.(FEATURE, origin) === false;
    } catch {
        return false;
    }
}

/** Whether nothing of this frame is on screen: it runs a plugin's code, or it is a view that is put away. */
function isUnseen(frame: HTMLIFrameElement): boolean {
    if (frame.closest(`[${CODE_FRAMES_ATTRIBUTE}]`) !== null) {
        return true;
    }
    return frame.hasAttribute(DRAWN_FRAME_ATTRIBUTE) && frame.getClientRects().length === 0;
}

const watched = new WeakSet<Document>();

/**
 * Hand focus back to where it was whenever a plugin's frame that shows nothing has it.
 *
 * The page learns that one has in three ways, and looks each time:
 *
 *  - focus going from the page into a frame is the page's window losing it: the window hears
 *    `blur` with the frame as its active element, a few milliseconds after the frame's script
 *    asked (measured on Electron 38), and the page looks as soon as that event is over;
 *  - focus going from one frame to another tells the page nothing, so the next key does: the main
 *    process says a key went down inside a frame, or that it kept one from the frame a plugin's
 *    code runs in;
 *  - and a press, which may have been what moved it.
 *
 * So the frame a plugin's code runs in is typed into never - the main process delivers it no
 * key - and a view that is put away at most once, by the key that gives it away.
 *
 * Once for a document, however many plugins it holds.
 */
export function returnFocusFromUnseenFrames(doc: Document, told?: Pick<AuthorInput, "onPress" | "onKey" | "onWithheld">): void {
    const view = doc.defaultView;
    if (!view || watched.has(doc)) {
        return;
    }
    watched.add(doc);
    const input = told ?? windowAuthorInput();
    const isFrame = (element: Element | null): element is HTMLIFrameElement => element instanceof view.HTMLIFrameElement;
    /**
     * What held focus, when last looked, that the author can see: something in the page, or a
     * frame on screen. Nothing when focus was on nothing - it goes back to nothing then, and not
     * to whatever the author had left before that.
     */
    let seen: HTMLElement | null = null;
    const look = (): void => {
        const active = doc.activeElement;
        if (!isFrame(active) || !isUnseen(active)) {
            seen = active instanceof view.HTMLElement && active !== doc.body ? active : null;
            return;
        }
        if (seen?.isConnected && !(isFrame(seen) && isUnseen(seen))) {
            seen.focus({ preventScroll: true });
        }
        if (doc.activeElement === active) {
            // Nothing to go back to, or it would not take focus: out of the frame all the same.
            active.blur();
            view.focus();
        }
    };
    // Never from inside the event that says focus moved. While a browser is in the middle of
    // moving focus from one frame to another it does not start moving it again: focus taken back
    // there changes what the page calls its active element and leaves the keyboard with the frame
    // (measured on Electron 38 - the page's own field read as focused, and every key still went
    // to the frame).
    const soon = (): void => void view.setTimeout(look, 0);
    doc.addEventListener("focusin", soon, true);
    view.addEventListener("blur", soon);
    input.onKey(look);
    input.onWithheld(look);
    // Once the press has moved what it moves.
    input.onPress(soon);
}
