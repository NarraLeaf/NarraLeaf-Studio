import { afterEach, describe, expect, it, vi } from "vitest";
import { REALM_LOG_LINES_AT_ONCE, REALM_LOG_LINE_EVERY_MS, REALM_LOG_LINE_MAX_LENGTH, createAllowance, createPacedLog } from "./pace";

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

describe("a plugin's lines on the workspace console", () => {
    afterEach(() => {
        vi.useRealTimers();
    });
    const written = () => {
        const lines: string[] = [];
        return { lines, write: (level: string, message: string) => void lines.push(`${level}: ${message}`) };
    };
    const leftOut = (count: number): string => `${count} left out`;

    it("writes a few at once, and owns up to the rest in one line when there is room again", () => {
        vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
        const { lines, write } = written();
        const paced = createPacedLog(write, leftOut);
        for (let turn = 1; turn <= REALM_LOG_LINES_AT_ONCE + 500; turn += 1) {
            paced.log("warning", `refused ${turn}`);
        }
        expect(lines).toHaveLength(REALM_LOG_LINES_AT_ONCE);
        expect(lines[0]).toBe("warning: refused 1");
        expect(lines[REALM_LOG_LINES_AT_ONCE - 1]).toBe(`warning: refused ${REALM_LOG_LINES_AT_ONCE}`);
        // Nothing more is said, and then - with nothing else being written - how many went unsaid.
        vi.advanceTimersByTime(REALM_LOG_LINE_EVERY_MS - 1);
        expect(lines).toHaveLength(REALM_LOG_LINES_AT_ONCE);
        vi.advanceTimersByTime(1);
        expect(lines.slice(REALM_LOG_LINES_AT_ONCE)).toEqual(["warning: 500 left out"]);
        vi.advanceTimersByTime(60_000);
        expect(lines).toHaveLength(REALM_LOG_LINES_AT_ONCE + 1);
    });

    it("says how many were left out ahead of the next line that is written", () => {
        let time = 0;
        const { lines, write } = written();
        const paced = createPacedLog(write, leftOut, () => time);
        for (let turn = 1; turn <= REALM_LOG_LINES_AT_ONCE + 3; turn += 1) {
            paced.log("info", `line ${turn}`);
        }
        time += REALM_LOG_LINE_EVERY_MS;
        paced.log("error", "the one that matters");
        expect(lines.slice(REALM_LOG_LINES_AT_ONCE)).toEqual(["warning: 3 left out", "error: the one that matters"]);
        // Said once: the line after that comes by itself.
        time += REALM_LOG_LINE_EVERY_MS;
        paced.log("info", "and the next");
        expect(lines.slice(REALM_LOG_LINES_AT_ONCE + 2)).toEqual(["info: and the next"]);
        paced.dispose();
        expect(lines).toHaveLength(REALM_LOG_LINES_AT_ONCE + 3);
    });

    it("waits out the rest when it is woken before there is room", () => {
        // The timer and the clock are two things, and need not agree.
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        let time = 1_000_000;
        const { lines, write } = written();
        const paced = createPacedLog(write, leftOut, () => time);
        for (let turn = 1; turn <= REALM_LOG_LINES_AT_ONCE + 2; turn += 1) {
            paced.log("info", `line ${turn}`);
        }
        vi.advanceTimersByTime(REALM_LOG_LINE_EVERY_MS);
        expect(lines).toHaveLength(REALM_LOG_LINES_AT_ONCE);
        time += REALM_LOG_LINE_EVERY_MS;
        vi.advanceTimersByTime(REALM_LOG_LINE_EVERY_MS);
        expect(lines.slice(REALM_LOG_LINES_AT_ONCE)).toEqual(["warning: 2 left out"]);
    });

    it("owns up to what it left out when the plugin goes, and writes nothing after", () => {
        vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
        const { lines, write } = written();
        const paced = createPacedLog(write, leftOut);
        for (let turn = 1; turn <= REALM_LOG_LINES_AT_ONCE + 7; turn += 1) {
            paced.log("info", `line ${turn}`);
        }
        paced.dispose();
        expect(lines.slice(REALM_LOG_LINES_AT_ONCE)).toEqual(["warning: 7 left out"]);
        // With all the room in the world, it still has nothing more to say.
        vi.advanceTimersByTime(60_000);
        paced.log("info", "after it has gone");
        paced.dispose();
        vi.advanceTimersByTime(60_000);
        expect(lines).toHaveLength(REALM_LOG_LINES_AT_ONCE + 1);
    });

    it("cuts a line that is longer than a line should be", () => {
        const { lines, write } = written();
        const paced = createPacedLog(write, leftOut);
        paced.log("info", "x".repeat(REALM_LOG_LINE_MAX_LENGTH + 5000));
        paced.log("info", "short");
        expect(lines[0]).toHaveLength("info: ".length + REALM_LOG_LINE_MAX_LENGTH + 1);
        expect(lines[0].endsWith("…")).toBe(true);
        expect(lines[1]).toBe("info: short");
        paced.dispose();
    });
});
