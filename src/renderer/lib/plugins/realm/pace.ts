/**
 * How often Studio does, at a plugin's word, something that costs Studio more than the word cost
 * the plugin.
 *
 * A message from a plugin's frame is cheap to send, and the frame is the plugin's: it sends as
 * many as it likes, as fast as it likes - a component that renders in a loop does so without
 * meaning any harm. Most of what a message asks for is bounded by what it may say, and most of
 * the rest is paid once however often it is asked: what Studio draws for a view is drawn once
 * for a burst of messages, by React's own doing, and a key is repeated in Studio's page only when
 * the main process saw it pressed. Measured in a real window, twenty thousand messages asking
 * for a list to be drawn again cost the page the reading of them and a dozen changes to its
 * document.
 *
 * A notification is paid for every time: it takes a place in the corner of the window and a line
 * in the history. Those are counted here.
 *
 * The count is not a setting. The numbers are what an author's own use of a plugin cannot reach.
 */

/**
 * How many notifications a plugin puts up with no pause, and how soon there is room for another:
 * about what the corner of the window shows at a time, and the time one stays there.
 */
export const REALM_NOTIFICATIONS_AT_ONCE = 5;
export const REALM_NOTIFICATION_EVERY_MS = 5000;

/**
 * What became of one thing asked for: it went ahead, or it was held back - and whether that is
 * the first held back since there was last room. A plugin that keeps asking is told once that it
 * is asking too often, not once for each time it asked.
 */
export type Allowed = "yes" | "no" | "no, as before";

export type Allowance = {
    /** Whether one more may go ahead now. Counts it when it may. */
    take(): Allowed;
    /** How long until there is room for one more; zero when there is room now. */
    waitMs(): number;
};

/**
 * @param atOnce How many may go ahead with no pause between them.
 * @param everyMs How long it takes for room for one more to come back, up to `atOnce` again.
 */
export function createAllowance(atOnce: number, everyMs: number, now: () => number = () => Date.now()): Allowance {
    let room = atOnce;
    let at = now();
    let holding = false;
    const refill = (): void => {
        const time = now();
        const gained = (time - at) / everyMs;
        // A clock that was set back gives nothing and takes nothing.
        if (gained > 0) {
            room = Math.min(atOnce, room + gained);
        }
        at = time;
    };
    return {
        take: () => {
            refill();
            if (room >= 1) {
                room -= 1;
                holding = false;
                return "yes";
            }
            if (holding) {
                return "no, as before";
            }
            holding = true;
            return "no";
        },
        waitMs: () => {
            refill();
            return room >= 1 ? 0 : Math.ceil((1 - room) * everyMs);
        },
    };
}
