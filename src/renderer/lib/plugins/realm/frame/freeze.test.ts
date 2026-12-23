import { describe, expect, it } from "vitest";
import { makeFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { frameFreezeGuard } from "./freeze";

/**
 * The frame cannot import Studio's guard, which reads Studio's own state, so it has a copy of the
 * few rules that turn "frozen, and this is the sentence" into what a control renders. This is what
 * keeps the copy from drifting: every method, for every combination that changes an answer.
 */
describe("the freeze guard a framed plugin gets", () => {
    it("answers as Studio's own does", () => {
        const handler = (a: number, b: number) => a + b;
        for (const frozen of [false, true]) {
            const studio = makeFreezeGuard(frozen, "Frozen.");
            const frame = frameFreezeGuard({ frozen, reason: "Frozen." });
            expect(frame.frozen).toBe(studio.frozen);
            expect(frame.reason).toBe(studio.reason);
            for (const ownDisabled of [undefined, false, true]) {
                for (const ownTooltip of [undefined, "Remove language"]) {
                    expect(frame.writes(ownDisabled, ownTooltip)).toEqual(studio.writes(ownDisabled, ownTooltip));
                }
                expect(frame.menuRow(ownDisabled)).toEqual(studio.menuRow(ownDisabled));
            }
            expect(frame.gesture(handler)).toBe(studio.gesture(handler));
            expect(frame.run(handler)(2, 3)).toBe(studio.run(handler)(2, 3));
        }
    });
});
