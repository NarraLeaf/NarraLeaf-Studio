/**
 * How much Studio draws over its own window for one plugin, and when.
 *
 * A list, a menu and a picker are answers to something the author did: they pressed the plugin's
 * select, right-clicked its row. So they open only just after the author used something of the
 * plugin's - as Studio itself saw it, see `authorInput.ts` - and one thing the author did opens a
 * few of them, not any number: a plugin that opens its menu again each time the author closes it
 * runs out, and has to wait for the author to do something else.
 */

import { REALM_AUTHOR_ACT_MS } from "./protocol";

/** How many lists, menus and pickers one thing the author did can open. */
export const REALM_POPUPS_PER_ACT = 4;

export type StandInBudget = {
    /** The author used something of the plugin's. */
    acted(): void;
    /** Whether a list, a menu or a picker may open now. Counts it when it may. */
    takePopup(): boolean;
};

export function createStandInBudget(now: () => number = () => Date.now()): StandInBudget {
    let actedAt = Number.NEGATIVE_INFINITY;
    let popups = 0;
    return {
        acted: () => {
            actedAt = now();
            popups = 0;
        },
        takePopup: () => {
            if (now() - actedAt > REALM_AUTHOR_ACT_MS || popups >= REALM_POPUPS_PER_ACT) {
                return false;
            }
            popups += 1;
            return true;
        },
    };
}
