/** @vitest-environment jsdom */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardEasterEgg } from "./DashboardEasterEgg";

function pressKeys(keys: string, target: EventTarget = window) {
    for (const key of keys) {
        target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }
}

function findOverlay() {
    return document.querySelector('[data-dashboard-easter-egg="yanye"]');
}

describe("DashboardEasterEgg", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    it("triggers only while the dashboard is active and lasts five seconds", () => {
        const { rerender } = render(<DashboardEasterEgg active={false} />);

        act(() => pressKeys("yanye"));
        expect(findOverlay()).toBeNull();

        rerender(<DashboardEasterEgg active />);
        act(() => pressKeys("yanye"));

        const overlay = findOverlay();
        expect(overlay).not.toBeNull();
        expect(overlay?.querySelectorAll(".nl-egg-snow").length).toBeGreaterThan(0);
        expect(overlay?.querySelectorAll(".nl-egg-leaf").length).toBeGreaterThan(0);

        act(() => vi.advanceTimersByTime(4999));
        expect(findOverlay()).not.toBeNull();

        act(() => vi.advanceTimersByTime(1));
        expect(findOverlay()).toBeNull();
    });

    it("does not trigger while typing into an editable element", () => {
        render(<DashboardEasterEgg active />);
        const input = document.createElement("input");
        document.body.append(input);
        input.focus();

        act(() => pressKeys("yanye", input));
        expect(findOverlay()).toBeNull();

        input.remove();
    });

    it("removes the effect when the dashboard becomes inactive", () => {
        const { rerender } = render(<DashboardEasterEgg active />);

        act(() => pressKeys("yanye"));
        expect(findOverlay()).not.toBeNull();

        rerender(<DashboardEasterEgg active={false} />);
        expect(findOverlay()).toBeNull();
    });
});
