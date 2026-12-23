import { describe, expect, it } from "vitest";
import { createAllowance } from "./pace";

describe("a count that fills again with time", () => {
    it("lets so many go ahead at once, then one for each stretch of time that passes", () => {
        let time = 1000;
        const allowance = createAllowance(3, 100, () => time);
        expect([allowance.take(), allowance.take(), allowance.take()]).toEqual(["yes", "yes", "yes"]);
        expect(allowance.take()).toBe("no");
        time += 99;
        expect(allowance.take()).toBe("no, as before");
        time += 1;
        expect(allowance.take()).toBe("yes");
        expect(allowance.take()).toBe("no");
    });

    it("never holds more than it started with, however long nothing was asked for", () => {
        let time = 0;
        const allowance = createAllowance(2, 100, () => time);
        time += 60_000;
        expect([allowance.take(), allowance.take(), allowance.take()]).toEqual(["yes", "yes", "no"]);
    });

    it("says a refusal is new once for each run of them", () => {
        let time = 0;
        const allowance = createAllowance(1, 100, () => time);
        expect(allowance.take()).toBe("yes");
        expect([allowance.take(), allowance.take(), allowance.take()]).toEqual(["no", "no, as before", "no, as before"]);
        time += 100;
        expect(allowance.take()).toBe("yes");
        // Room came back and was used: being out of it again is news again.
        expect(allowance.take()).toBe("no");
    });

    it("says how long until there is room, and gives nothing for a clock set back", () => {
        let time = 5000;
        const allowance = createAllowance(1, 200, () => time);
        expect(allowance.waitMs()).toBe(0);
        allowance.take();
        expect(allowance.waitMs()).toBe(200);
        time += 150;
        expect(allowance.waitMs()).toBe(50);
        time -= 4000;
        expect(allowance.take()).toBe("no");
        expect(allowance.waitMs()).toBe(50);
        time += 50;
        expect(allowance.take()).toBe("yes");
    });
});
