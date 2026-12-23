/**
 * Which of a plugin's frames may move the keyboard's focus by script.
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
 * What that leaves is the few seconds after the author used the plugin, in which it can move
 * focus to a view of its own - which is what those seconds are for.
 */

const FEATURE = "focus-without-user-activation";

/** For a frame's `allow`: its script may move focus at any time. For what the author asked to have opened. */
export const FRAME_FOCUS_AT_WILL = `${FEATURE} 'src'`;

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
