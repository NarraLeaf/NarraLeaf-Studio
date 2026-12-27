import { describe, expect, it } from "vitest";

import { getAllAppSettings } from "@/lib/settings/registry";
import { SettingValueType } from "@/lib/settings/types";
import { SERVER_WITHHELD_PREFERENCE_KEYS, UNEXPORTED_PREFERENCE_KEYS } from "@shared/constants/settingsScopes";
import { STORE_SOURCE_KEY } from "@shared/constants/storeSource";
import { UPDATE_SOURCE_KEY } from "@shared/constants/update";
import { DOWNLOAD_REWRITES_KEY, USE_SYSTEM_PROXY_KEY } from "@shared/types/downloadSource";

import { importWithheldKeys, preferenceKeys } from "./settingsScope";

/**
 * Which settings an import reports and does not write, by where its document came from.
 *
 * The list of what a server may not write is spelled as literals in `@shared`, which imports
 * nothing; this is where those spellings are held to the keys the product actually reads, and
 * where the list is held to the registry - a mirror added to the network pane and left off the
 * list would be one a server could set.
 */
describe("what an import holds back", () => {
    it("names the keys the product reads, under the names it reads them by", () => {
        for (const key of [USE_SYSTEM_PROXY_KEY, STORE_SOURCE_KEY, DOWNLOAD_REWRITES_KEY, UPDATE_SOURCE_KEY]) {
            expect(SERVER_WITHHELD_PREFERENCE_KEYS, key).toContain(key);
        }
        // Every one of them a setting this build has: a key spelled wrongly here holds nothing back.
        const known = new Set(preferenceKeys());
        for (const key of SERVER_WITHHELD_PREFERENCE_KEYS) {
            expect(known.has(key), key).toBe(true);
        }
    });

    it("holds back, from a server, the whole network pane and every download source", () => {
        const withheld = new Set(importWithheldKeys("server"));
        const sources = getAllAppSettings().filter(
            setting => setting.category === "network" || setting.type === SettingValueType.Source,
        );

        expect(sources.length).toBeGreaterThanOrEqual(8);
        for (const setting of sources) {
            expect(withheld.has(setting.key), setting.key).toBe(true);
        }
        for (const key of SERVER_WITHHELD_PREFERENCE_KEYS) {
            expect(withheld.has(key), key).toBe(true);
        }
    });

    it("holds back, from anywhere, only what an export leaves out", () => {
        expect(importWithheldKeys("file").sort()).toEqual([...UNEXPORTED_PREFERENCE_KEYS].sort());
        for (const key of UNEXPORTED_PREFERENCE_KEYS) {
            expect(importWithheldKeys("server"), key).toContain(key);
        }
    });
});
