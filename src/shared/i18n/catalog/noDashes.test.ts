import { describe, expect, it } from "vitest";
import { en } from "./en";
import { ja } from "./ja";
import { zhHant } from "./zh-Hant";
import { zh } from "./zh";

/**
 * Interface copy has no em dash, in any language (docs/help-system.md §3, docs/design-system.md §9).
 * A dash joins two thoughts into one line; Studio's copy says one thing per sentence, so the second
 * half becomes a sentence of its own or goes. The en dash of a range (`0:02 – 0:04`) is not checked.
 *
 * The one place a dash is the content is a format example: the paste wizard's separator choices
 * show the author the line shape each one splits on.
 */
const FORMAT_EXAMPLES = new Set(["story.paste.separator.dash"]);
const DASH = /[—―]/;

function collectDashes(value: unknown, path: string, out: string[]): void {
    if (typeof value === "string") {
        if (DASH.test(value) && !FORMAT_EXAMPLES.has(path)) out.push(`${path}: ${value}`);
        return;
    }
    if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
            collectDashes(child, path ? `${path}.${key}` : key, out);
        }
    }
}

describe.each([["en", en], ["zh", zh], ["zh-Hant", zhHant], ["ja", ja]] as const)("%s catalog", (_language, catalog) => {
    it("uses no em dash outside a format example", () => {
        const offenders: string[] = [];
        collectDashes(catalog, "", offenders);
        expect(offenders).toEqual([]);
    });
});
