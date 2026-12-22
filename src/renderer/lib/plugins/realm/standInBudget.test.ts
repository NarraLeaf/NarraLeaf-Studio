import { describe, expect, it } from "vitest";
import { REALM_AUTHOR_ACT_MS } from "./protocol";
import { REALM_POPUPS_PER_ACT, createStandInBudget } from "./standInBudget";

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
});
