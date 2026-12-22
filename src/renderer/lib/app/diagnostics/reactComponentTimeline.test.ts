import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installReactComponentTimelineDrain } from "./reactComponentTimeline";

const measureNames = () => performance.getEntriesByType("measure").map(entry => entry.name).sort();

describe("React's component timings in a development window", () => {
    let uninstall: () => void = () => undefined;

    beforeEach(() => performance.clearMeasures());

    afterEach(() => {
        uninstall();
        performance.clearMeasures();
    });

    it("are cleared once written, and nobody else's are", async () => {
        performance.measure("\u200bSurface", { start: 0, end: 1, detail: { devtools: { properties: [] } } });
        uninstall = installReactComponentTimelineDrain();
        for (let round = 0; round < 50; round++) {
            performance.measure("\u200bSurface", { start: 0, end: 1 });
            performance.measure("\u200bnl.button", { start: 0, end: 1 });
        }
        performance.measure("nl.save.write", { start: 0, end: 1 });
        performance.measure("Update", { start: 0, end: 1 });

        await expect.poll(measureNames).toEqual(["Update", "nl.save.write"]);
    });
});
