import { describe, expect, it } from "vitest";
import { zh } from "./zh";
import { zhHant } from "./zh-Hant";

/**
 * Studio's Chinese interface copy ends without a full stop: labels, hints, empty states,
 * placeholders and confirmations are statements, and a trailing 。 makes a short line read as a
 * paragraph. Sentences inside one string are still joined with 。, ； or ，; only the end is checked.
 *
 * `game` used to be exempt as the player's prose rather than Studio's. It is not: everything in
 * that namespace is still the shell speaking to the player - a save that would not load, a write
 * that could not be confirmed - and the exemption only let the two conventions drift apart. The
 * authored story is not in this catalog; it arrives from the project's own translation files.
 */
const EXEMPT_NAMESPACES = new Set<string>();

function collectTrailingFullStops(value: unknown, path: string, out: string[]): void {
    if (typeof value === "string") {
        if (value.trimEnd().endsWith("。")) {
            out.push(path);
        }
        return;
    }
    if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
            collectTrailingFullStops(child, path ? `${path}.${key}` : key, out);
        }
    }
}

describe.each([["zh", zh], ["zh-Hant", zhHant]] as const)("%s catalog punctuation", (_locale, catalog) => {
    it("ends no interface string with a full stop", () => {
        const offenders: string[] = [];
        for (const [namespace, messages] of Object.entries(catalog)) {
            if (!EXEMPT_NAMESPACES.has(namespace)) {
                collectTrailingFullStops(messages, namespace, offenders);
            }
        }
        expect(offenders).toEqual([]);
    });
});
