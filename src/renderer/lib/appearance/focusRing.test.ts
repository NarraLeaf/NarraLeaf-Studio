import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

/**
 * `.nl-focus-ring` says where the keyboard is.
 *
 * It was written on `:focus`, which a button pressed with the pointer matches for as long as it keeps
 * the focus, so every pin, compare button and list row that had been clicked wore the outline until
 * something else was clicked. jsdom does not decide `:focus-visible`, so what is held here is the
 * rule itself.
 */
const CSS = readFileSync(join(process.cwd(), "src", "renderer", "styles", "styles.css"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "");

describe("the focus ring", () => {
    it("is drawn for the keyboard's focus and never for the pointer's", () => {
        const selectors = CSS.match(/\.nl-focus-ring[^\s,{]*/g) ?? [];

        expect(selectors).toEqual([".nl-focus-ring:focus-visible"]);
    });

    it("outranks the global rule that clears a button's outline", () => {
        const rule = /\.nl-focus-ring:focus-visible\s*\{([^}]*)\}/.exec(CSS)?.[1] ?? "";

        expect(rule).toMatch(/outline:[^;]*!important/);
    });
});
