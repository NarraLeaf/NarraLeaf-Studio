// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Where the stack of messages sits: under everything that stands above the content area. */

const observers: Array<{ callback: () => void; targets: Element[] }> = [];

vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({ t: (key: string) => key, tn: (key: string) => key, locale: "en" }),
}));

const context = {
    services: {
        get: () => ({
            getStore: () => ({ getNotifications: () => [{ id: "n1", type: "info", message: "Saved" }] }),
            getEvents: () => ({ on: () => () => undefined }),
        }),
    },
};
vi.mock("../../context", () => ({ useWorkspace: () => ({ context }) }));

import { NotificationContainer } from "./NotificationContainer";

beforeEach(() => {
    observers.length = 0;
    vi.stubGlobal("ResizeObserver", class {
        private readonly entry: { callback: () => void; targets: Element[] };
        constructor(callback: () => void) {
            this.entry = { callback, targets: [] };
            observers.push(this.entry);
        }
        observe(target: Element) { this.entry.targets.push(target); }
        unobserve() { /* unused */ }
        disconnect() { this.entry.targets = []; }
    });
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe("where messages are shown", () => {
    it("keeps clear of a line that appears above the content area, and of its button", () => {
        const areaRef = createRef<HTMLDivElement>();
        let top = 40;
        const area = document.createElement("div");
        area.getBoundingClientRect = () => ({ top }) as DOMRect;
        (areaRef as { current: HTMLDivElement | null }).current = area;

        const { container } = render(<NotificationContainer areaRef={areaRef} />);
        const stack = container.querySelector<HTMLElement>("[data-notifications]")!;
        expect(stack.style.top).toBe("56px");

        // The reconnect bar comes up, taking its height off the area.
        top = 76;
        act(() => observers.filter(entry => entry.targets.includes(area)).forEach(entry => entry.callback()));
        expect(stack.style.top).toBe("92px");
    });
});
