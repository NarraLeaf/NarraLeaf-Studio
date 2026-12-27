import { describe, expect, it } from "vitest";

import { isTeamReconnecting, medianOf, teamLatencyTone } from "./useTeamLatency";

describe("the latency figure", () => {
    it("is the middle of the samples, so one slow answer does not move it", () => {
        expect(medianOf([20, 22, 900, 21, 23])).toBe(22);
        expect(medianOf([12.4])).toBe(12);
    });

    it("reads on the same steps as the server's console", () => {
        expect(teamLatencyTone(30)).toBe("ok");
        expect(teamLatencyTone(149)).toBe("ok");
        expect(teamLatencyTone(150)).toBe("slow");
        expect(teamLatencyTone(399)).toBe("slow");
        expect(teamLatencyTone(400)).toBe("bad");
    });
});

describe("isTeamReconnecting", () => {
    it("is a session that was up, now retrying", () => {
        expect(isTeamReconnecting({ state: "connecting" }, true)).toBe(true);
        expect(isTeamReconnecting({ state: "offline" }, true)).toBe(true);
    });

    it("is not the first connection, nor a session that is up", () => {
        expect(isTeamReconnecting({ state: "connecting" }, false)).toBe(false);
        expect(isTeamReconnecting({ state: "ready" }, true)).toBe(false);
        expect(isTeamReconnecting({ state: "idle" }, true)).toBe(false);
    });

    it("is not a session that will not come back on its own", () => {
        expect(isTeamReconnecting({ state: "offline", problem: { kind: "signed-out" } }, true)).toBe(false);
    });
});
