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
 * Two things are paid for every time, and are counted here: a notification, which takes a place
 * in the corner of the window and a line in the history; and a line on the workspace console,
 * written for every message Studio turns away - three thousand of them for three thousand
 * messages, until nothing else can be found there.
 *
 * Neither count is a setting. The numbers are what an author's own use of a plugin cannot reach.
 */

/**
 * How many notifications a plugin puts up with no pause, and how soon there is room for another:
 * about what the corner of the window shows at a time, and the time one stays there.
 */
export const REALM_NOTIFICATIONS_AT_ONCE = 5;
export const REALM_NOTIFICATION_EVERY_MS = 5000;

/**
 * How many lines one plugin writes to the workspace console with no pause, and how soon there is
 * room for another. A plugin that loads and is turned away a few times writes a handful.
 */
export const REALM_LOG_LINES_AT_ONCE = 30;
export const REALM_LOG_LINE_EVERY_MS = 1000;
/** The longest line written for a plugin; the rest of it is cut. */
export const REALM_LOG_LINE_MAX_LENGTH = 4000;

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

export type RealmLog = (level: "info" | "warning" | "error", message: string) => void;

export type PacedLog = {
    log: RealmLog;
    /** Nothing more is written. Lines still left out are owned up to first. */
    dispose(): void;
};

/**
 * One plugin's lines on the workspace console, a few at a time.
 *
 * The lines past that are not written, and not dropped without a word either: they are counted,
 * and the count is written as a line of its own when there is room again - ahead of whatever is
 * written next, or by itself when nothing is.
 *
 * @param leftOut The line that says how many were left out.
 */
export function createPacedLog(write: RealmLog, leftOut: (count: number) => string, now: () => number = () => Date.now()): PacedLog {
    const lines = createAllowance(REALM_LOG_LINES_AT_ONCE, REALM_LOG_LINE_EVERY_MS, now);
    let skipped = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    const ownUp = (): void => {
        if (skipped > 0) {
            const count = skipped;
            skipped = 0;
            write("warning", leftOut(count));
        }
    };
    const later = (): void => {
        timer = null;
        if (skipped === 0) {
            return;
        }
        if (lines.take() === "yes") {
            ownUp();
        } else {
            // Woken a moment early: wait out the rest.
            timer = setTimeout(later, Math.max(1, lines.waitMs()));
        }
    };
    return {
        log: (level, message) => {
            if (disposed) {
                return;
            }
            if (lines.take() !== "yes") {
                skipped += 1;
                timer ??= setTimeout(later, Math.max(1, lines.waitMs()));
                return;
            }
            ownUp();
            write(level, message.length > REALM_LOG_LINE_MAX_LENGTH ? `${message.slice(0, REALM_LOG_LINE_MAX_LENGTH)}…` : message);
        },
        dispose: () => {
            if (disposed) {
                return;
            }
            disposed = true;
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }
            ownUp();
        },
    };
}
