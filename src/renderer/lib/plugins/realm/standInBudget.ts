/**
 * How much Studio draws over its own window for one plugin, and when.
 *
 * A list, a menu and a picker are answers to something the author did: they pressed the plugin's
 * select, right-clicked its row. So they open only just after the author used something of the
 * plugin's - as Studio itself saw it, see `authorInput.ts` - and one thing the author did opens a
 * few of them, not any number: a plugin that opens its menu again each time the author closes it
 * runs out, and has to wait for the author to do something else.
 *
 * A dialog may also be something the plugin has to say with nobody having asked: that the
 * service it talks to is down, that a file it keeps is broken. Those are let through one at a
 * time, and each one the author closes without agreeing to anything makes the plugin wait twice
 * as long before the next - so a dialog that comes back every time it is closed comes back
 * seconds later, then minutes later, and never as a wall of them.
 */

import { REALM_AUTHOR_ACT_MS } from "./protocol";

/** How many lists, menus and pickers one thing the author did can open. */
export const REALM_POPUPS_PER_ACT = 4;
/** How many dialogs one thing the author did can open. */
export const REALM_DIALOGS_PER_ACT = 4;
/** How many dialogs a plugin has up at once, over all of its views and from no view. */
export const REALM_DIALOGS_AT_ONCE = 4;
/** The longest a plugin waits to say something unasked again, however often it was dismissed. */
export const REALM_UNASKED_WAIT_MAX_MS = 5 * 60_000;
/** A plugin that has said nothing unasked for this long starts again with a clean record. */
export const REALM_UNASKED_FORGIVEN_MS = 10 * 60_000;
/** The least time between one unasked dialog closing and the next opening, agreed to or not. */
const UNASKED_GAP_MS = 1000;

/** Whether a dialog opened in answer to something the author did, or on the plugin's own account. */
export type DialogTerms = "asked" | "unasked";

export type StandInBudget = {
    /** The author used something of the plugin's. */
    acted(): void;
    /** Whether a list, a menu or a picker may open now. Counts it when it may. */
    takePopup(): boolean;
    /**
     * Whether a dialog may open now, and on what terms. `orUnasked` is false while there is still
     * a chance that the author's press is on its way: null then means "not yet", not "no".
     */
    takeDialog(orUnasked: boolean): DialogTerms | null;
    /** A dialog closed. `agreed`: the author chose its affirmative answer rather than leaving it. */
    dialogClosed(terms: DialogTerms, agreed: boolean): void;
};

export function createStandInBudget(now: () => number = () => Date.now()): StandInBudget {
    let actedAt = Number.NEGATIVE_INFINITY;
    let popups = 0;
    let dialogs = 0;
    let unaskedUp = 0;
    /** Unasked dialogs in a row that the author closed without agreeing to anything. */
    let dismissed = 0;
    let unaskedClosedAt = Number.NEGATIVE_INFINITY;
    let unaskedNotBefore = Number.NEGATIVE_INFINITY;
    const justActed = (): boolean => now() - actedAt <= REALM_AUTHOR_ACT_MS;
    return {
        acted: () => {
            actedAt = now();
            popups = 0;
            dialogs = 0;
        },
        takePopup: () => {
            if (!justActed() || popups >= REALM_POPUPS_PER_ACT) {
                return false;
            }
            popups += 1;
            return true;
        },
        takeDialog: orUnasked => {
            if (justActed() && dialogs < REALM_DIALOGS_PER_ACT) {
                dialogs += 1;
                return "asked";
            }
            if (!orUnasked || unaskedUp > 0 || now() < unaskedNotBefore) {
                return null;
            }
            if (now() - unaskedClosedAt > REALM_UNASKED_FORGIVEN_MS) {
                dismissed = 0;
            }
            unaskedUp += 1;
            return "unasked";
        },
        dialogClosed: (terms, agreed) => {
            if (terms !== "unasked") {
                return;
            }
            unaskedUp = Math.max(0, unaskedUp - 1);
            unaskedClosedAt = now();
            dismissed = agreed ? 0 : dismissed + 1;
            const wait = dismissed === 0 ? UNASKED_GAP_MS : Math.min(REALM_UNASKED_WAIT_MAX_MS, 2 ** dismissed * 1000);
            unaskedNotBefore = now() + wait;
        },
    };
}
