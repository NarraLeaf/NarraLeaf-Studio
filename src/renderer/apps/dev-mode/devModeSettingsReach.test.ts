import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PREVIEW_READABLE_STATE_KEYS } from "@shared/constants/settingsScopes";
import { DEVELOPER_MODE_KEY } from "@/lib/developer/developerMode";
import { LOCALIZED_COMMANDS_KEY } from "@/lib/settings/commandLanguageOptions";
import { TOOLTIP_DELAY_KEY } from "@/lib/settings/tooltipOptions";
import { UI_FONT_FAMILY_KEY } from "@/lib/settings/uiFontOptions";

/**
 * The main process tells a Dev Mode window the settings on `PREVIEW_READABLE_STATE_KEYS` and reads
 * every other one to it as unset. A setting observed by the code a preview runs and missing from
 * that list would not fail anywhere: the frame would be drawn from the default and stay that way,
 * whatever the author chose. So the list is held here to what the observers name.
 */
describe("the settings a Dev Mode window is told", () => {
    const LIB = path.resolve(__dirname, "../../lib");

    /** The keys an observer module hands to `observeGlobalSettings`, constants resolved by name. */
    function observedKeys(file: string, constants: Record<string, string>): string[] {
        const source = readFileSync(path.join(LIB, file), "utf-8");
        const list = /observeGlobalSettings\(\s*\[([^\]]*)\]/.exec(source);
        expect(list, `${file} no longer hands observeGlobalSettings a literal list`).not.toBeNull();
        return list![1]!.split(",").map(entry => entry.trim()).filter(Boolean).map(entry => {
            const literal = /^["']([^"']+)["']$/.exec(entry);
            if (literal) {
                return literal[1]!;
            }
            expect(constants, `${entry} in ${file} is not a key this test knows`).toHaveProperty(entry);
            return constants[entry]!;
        });
    }

    it("are the ones the modules it runs observe", () => {
        const observed = [
            ...observedKeys("zoom/index.ts", {}),
            ...observedKeys("appearance/index.ts", { UI_FONT_FAMILY_KEY, TOOLTIP_DELAY_KEY }),
            ...observedKeys("developer/developerMode.ts", { DEVELOPER_MODE_KEY }),
            ...observedKeys("i18n/bootstrap.ts", { LOCALIZED_COMMANDS_KEY }),
        ];
        expect([...observed].sort()).toEqual([...PREVIEW_READABLE_STATE_KEYS].sort());
    });
});
