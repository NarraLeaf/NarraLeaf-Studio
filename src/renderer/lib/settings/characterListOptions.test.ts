import { describe, expect, it } from "vitest";
import {
    CHARACTER_LIST_LAYOUT_DEFAULT,
    CHARACTER_LIST_LAYOUT_OPTIONS,
    resolveCharacterListGrouping,
    resolveCharacterListLayout,
    resolveGroupSubmenus,
} from "./characterListOptions";

/**
 * The stored value is untyped JSON off global state, so it can be anything - a value written by an
 * older build, a hand-edited global.json, or the `undefined` a first run hands back. Every one of
 * those has to land on an arrangement a picker can actually draw: an unrecognised string would reach
 * the menu and file nobody under anything while the settings page still showed a choice.
 */
describe("the layout of character lists", () => {
    it("keeps every value the settings page can produce", () => {
        expect(CHARACTER_LIST_LAYOUT_OPTIONS).toEqual(["submenus", "grouped", "all"]);
        for (const option of CHARACTER_LIST_LAYOUT_OPTIONS) {
            expect(resolveCharacterListLayout(option), option).toBe(option);
        }
    });

    it("falls back to the default for anything it does not recognise", () => {
        for (const stored of [undefined, null, "", "group", "flat", true, 1, {}, []]) {
            expect(resolveCharacterListLayout(stored), JSON.stringify(stored)).toBe(CHARACTER_LIST_LAYOUT_DEFAULT);
        }
    });

    it("answers both readers: how a list is filed, and whether a menu opens groups beside it", () => {
        const read = (stored: unknown) => [resolveCharacterListGrouping(stored), resolveGroupSubmenus(stored)];
        expect(read("submenus")).toEqual(["grouped", true]);
        expect(read("grouped")).toEqual(["grouped", false]);
        expect(read("all")).toEqual(["all", false]);
        expect(read(undefined)).toEqual(["grouped", true]);
    });
});
