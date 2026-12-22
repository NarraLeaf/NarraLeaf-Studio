// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VersionSurface } from "../../hooks/useVersionSurface";
import type { FlatHistoryEntry } from "./versionRailModel";
import { HistoryList } from "./VersionRail";

/**
 * What the history's header offers, and that the day a reader is in stays named under it while the
 * list is scrolled.
 *
 * The separators stick under the header, and the header is one line, two or three depending on what
 * the list needs. They used to stick at the height of the first line whatever it was, so the longer
 * lists - the ones long enough to scroll - drew every separator behind the header.
 */

vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({
        t: (key: string) => key,
        has: () => false,
        tn: (key: string, count: number) => `${key}(${count})`,
        locale: "en",
    }),
}));
vi.mock("@/apps/workspace/context", () => ({ useWorkspace: () => ({ context: null }), useOptionalWorkspace: () => null }));
vi.mock("@/lib/app/bridge", () => ({ getInterface: () => ({}) }));

const layout = vi.hoisted(() => ({ height: 28, resized: new Set<() => void>() }));

beforeEach(() => {
    layout.height = 28;
    layout.resized.clear();
    vi.stubGlobal("ResizeObserver", class {
        constructor(private readonly callback: () => void) {}
        observe() { layout.resized.add(this.callback); }
        disconnect() { layout.resized.delete(this.callback); }
    });
    // jsdom lays nothing out, so the header is given the height the browser would.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
        .mockImplementation(() => ({ height: layout.height }) as DOMRect);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const DAY = 86_400_000;
const rows: FlatHistoryEntry[] = [3, 2, 1].map(number => ({
    revision: `rev-${number}`,
    number,
    message: `Version ${number}`,
    timestamp: Date.UTC(2026, 10, 1, 12) + number * DAY,
    merge: false,
}));

function list(overrides: Partial<VersionSurface> = {}, shown: FlatHistoryEntry[] = rows) {
    const surface = {
        state: { kind: "current", head: "rev-3", number: 3 },
        busy: null,
        frozen: null,
        compareBase: null,
        hiddenCheckpoints: 0,
        showCheckpoints: false,
        hasMoreHistory: false,
        ...overrides,
    } as unknown as VersionSurface;
    const view = render(<HistoryList surface={surface} rows={shown} />);
    const root = view.container.querySelector<HTMLElement>("[data-vcs-seam='history-list']")!;
    return { root, header: () => root.style.getPropertyValue("--nl-history-header") };
}

describe("the checkpoint control in the version history", () => {
    const control = (root: HTMLElement) => root.textContent?.includes("hideCheckpoints") ?? false;

    it("offers to hide checkpoints that are shown", () => {
        const shown = rows.map(row => ({ ...row, kind: "checkpoint" as const }));
        expect(control(list({ showCheckpoints: true }, shown).root)).toBe(true);
    });

    it("offers nothing on a project that has none yet, though it opens with them shown", () => {
        expect(control(list({ showCheckpoints: true }).root)).toBe(false);
    });
});

describe("the day separators in the version history", () => {
    it("stick at the height the header has, not at a fixed one", () => {
        layout.height = 60.4;
        const { root, header } = list();

        expect(header()).toBe("60px");
        const days = [...root.querySelectorAll<HTMLElement>(".sticky")].slice(1);
        expect(days).toHaveLength(3);
        for (const day of days) {
            expect(day.className).toContain("top-[var(--nl-history-header)]");
        }
    });

    it("move down when the header grows under them", () => {
        const { header } = list();
        expect(header()).toBe("28px");

        layout.height = 80;
        act(() => { for (const resized of [...layout.resized]) resized(); });

        expect(header()).toBe("80px");
    });
});
