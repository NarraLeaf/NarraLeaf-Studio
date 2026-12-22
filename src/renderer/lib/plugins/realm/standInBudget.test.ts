import { describe, expect, it } from "vitest";
import { REALM_AUTHOR_ACT_MS } from "./protocol";
import {
    REALM_DIALOGS_PER_ACT,
    REALM_POPUPS_PER_ACT,
    REALM_UNASKED_FORGIVEN_MS,
    REALM_UNASKED_WAIT_MAX_MS,
    createStandInBudget,
} from "./standInBudget";

describe("how much Studio draws over its window for one plugin", () => {
    it("opens a list only just after the author used something of the plugin's", () => {
        let at = 1_000_000;
        const budget = createStandInBudget(() => at);
        // Nobody has done anything: a plugin cannot put a menu over the window by itself.
        expect(budget.takePopup()).toBe(false);
        budget.acted();
        expect(budget.takePopup()).toBe(true);
        at += REALM_AUTHOR_ACT_MS + 1;
        expect(budget.takePopup()).toBe(false);
    });

    it("opens a few for one thing the author did, and no more until they do something else", () => {
        const budget = createStandInBudget(() => 5);
        budget.acted();
        for (let opened = 0; opened < REALM_POPUPS_PER_ACT; opened += 1) {
            expect(budget.takePopup()).toBe(true);
        }
        // A menu that comes back each time it is closed stops coming back.
        expect(budget.takePopup()).toBe(false);
        budget.acted();
        expect(budget.takePopup()).toBe(true);
    });

    it("opens the dialogs the author asked for, a few for each thing they did", () => {
        const budget = createStandInBudget(() => 5);
        budget.acted();
        for (let opened = 0; opened < REALM_DIALOGS_PER_ACT; opened += 1) {
            expect(budget.takeDialog(false)).toBe("asked");
        }
        expect(budget.takeDialog(false)).toBeNull();
    });

    it("lets a plugin say one thing unasked at a time", () => {
        let at = 1_000_000;
        const budget = createStandInBudget(() => at);
        // Not while the press that asked for it may still be on its way.
        expect(budget.takeDialog(false)).toBeNull();
        expect(budget.takeDialog(true)).toBe("unasked");
        expect(budget.takeDialog(true)).toBeNull();
        budget.dialogClosed("unasked", true);
        // Agreed to: the next may follow, after a breath.
        expect(budget.takeDialog(true)).toBeNull();
        at += 1001;
        expect(budget.takeDialog(true)).toBe("unasked");
    });

    it("makes a plugin wait twice as long each time the author closes what nobody asked for", () => {
        let at = 1_000_000;
        const budget = createStandInBudget(() => at);
        const waits: number[] = [];
        expect(budget.takeDialog(true)).toBe("unasked");
        for (let round = 0; round < 12; round += 1) {
            budget.dialogClosed("unasked", false);
            // The first moment the next is let through, to the second.
            let waited = 0;
            while (budget.takeDialog(true) === null) {
                at += 1000;
                waited += 1000;
            }
            waits.push(waited);
        }
        expect(waits.slice(0, 5)).toEqual([2000, 4000, 8000, 16_000, 32_000]);
        expect(Math.max(...waits)).toBe(REALM_UNASKED_WAIT_MAX_MS);
        budget.dialogClosed("unasked", false);
        // The author using the plugin does not wipe that out: what they ask for opens, and what
        // nobody asked for still waits.
        budget.acted();
        expect(budget.takeDialog(true)).toBe("asked");
        at += 6000;
        expect(budget.takeDialog(true)).toBeNull();
    });

    it("starts a plugin afresh once it has been quiet for a good while", () => {
        let at = 1_000_000;
        const budget = createStandInBudget(() => at);
        for (let round = 0; round < 6; round += 1) {
            expect(budget.takeDialog(true)).toBe("unasked");
            budget.dialogClosed("unasked", false);
            at += REALM_UNASKED_WAIT_MAX_MS;
        }
        at += REALM_UNASKED_FORGIVEN_MS;
        expect(budget.takeDialog(true)).toBe("unasked");
        budget.dialogClosed("unasked", false);
        at += 2000;
        expect(budget.takeDialog(true)).toBe("unasked");
    });
});
