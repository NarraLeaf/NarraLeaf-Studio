// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PanelPosition, type PanelDefinition } from "../../registry/types";
import { MAX_INACTIVE_KEEP_ALIVE_PANELS, useKeepAlivePanelIds } from "./useKeepAlivePanelIds";

afterEach(cleanup);

function makePanels(ids: readonly string[]): PanelDefinition[] {
    return ids.map(id => ({ id, title: id, icon: null, position: PanelPosition.Left }));
}

describe("useKeepAlivePanelIds", () => {
    it("mounts only the active panel until another one is opened", () => {
        const panels = makePanels(["pages", "layers", "assets"]);
        const { result, rerender } = renderHook(
            ({ active }: { active: string | null }) => useKeepAlivePanelIds(active, panels),
            { initialProps: { active: "pages" } },
        );

        expect([...result.current]).toEqual(["pages"]);

        rerender({ active: "layers" });
        expect([...result.current]).toEqual(["pages", "layers"]);

        rerender({ active: "pages" });
        expect([...result.current]).toEqual(["layers", "pages"]);
    });

    it("caps inactive panels and evicts the least recently used one", () => {
        const ids = Array.from({ length: MAX_INACTIVE_KEEP_ALIVE_PANELS + 4 }, (_, index) => `panel-${index + 1}`);
        const panels = makePanels(ids);
        const { result, rerender } = renderHook(
            ({ active }: { active: string | null }) => useKeepAlivePanelIds(active, panels),
            { initialProps: { active: ids[0] } },
        );

        for (const id of ids.slice(1)) {
            rerender({ active: id });
        }

        expect([...result.current]).toEqual(ids.slice(-(MAX_INACTIVE_KEEP_ALIVE_PANELS + 1)));
        expect(result.current.size).toBe(MAX_INACTIVE_KEEP_ALIVE_PANELS + 1);
        expect(result.current.has(ids[0])).toBe(false);
    });

    it("re-adds an evicted panel when it becomes active again", () => {
        const ids = Array.from({ length: MAX_INACTIVE_KEEP_ALIVE_PANELS + 4 }, (_, index) => `panel-${index + 1}`);
        const panels = makePanels(ids);
        const { result, rerender } = renderHook(
            ({ active }: { active: string | null }) => useKeepAlivePanelIds(active, panels),
            { initialProps: { active: ids[0] } },
        );
        for (const id of ids.slice(1)) {
            rerender({ active: id });
        }
        expect(result.current.has(ids[0])).toBe(false);

        rerender({ active: ids[0] });

        expect([...result.current]).toEqual([...ids.slice(-MAX_INACTIVE_KEEP_ALIVE_PANELS), ids[0]]);
        const oldestKeptBeforeReactivation = ids[ids.length - (MAX_INACTIVE_KEEP_ALIVE_PANELS + 1)];
        expect(result.current.has(oldestKeptBeforeReactivation)).toBe(false);
    });

    it("refreshes the LRU position of a kept panel when it becomes active again", () => {
        const ids = Array.from({ length: MAX_INACTIVE_KEEP_ALIVE_PANELS + 5 }, (_, index) => `panel-${index + 1}`);
        const panels = makePanels(ids);
        const { result, rerender } = renderHook(
            ({ active }: { active: string | null }) => useKeepAlivePanelIds(active, panels),
            { initialProps: { active: ids[0] } },
        );
        for (const id of ids.slice(1, -1)) {
            rerender({ active: id });
        }

        rerender({ active: "panel-5" });
        rerender({ active: "panel-11" });

        expect(result.current.has("panel-4")).toBe(false);
        expect(result.current.has("panel-5")).toBe(true);
        expect([...result.current].at(-1)).toBe("panel-11");
    });

    it("drops panels that unregister", () => {
        const initialPanels = makePanels(["pages", "layers", "assets"]);
        const { result, rerender } = renderHook(
            ({ active, panels }: { active: string; panels: PanelDefinition[] }) => useKeepAlivePanelIds(active, panels),
            { initialProps: { active: "pages", panels: initialPanels } },
        );
        rerender({ active: "layers", panels: initialPanels });
        expect([...result.current]).toEqual(["pages", "layers"]);

        rerender({ active: "layers", panels: makePanels(["layers", "assets"]) });
        expect([...result.current]).toEqual(["layers"]);
    });
});
