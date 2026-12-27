import { describe, expect, it } from "vitest";
import { WINDOW_ICON_DEFAULT, WINDOW_ICON_IDS, WINDOW_ICON_KEY } from "@shared/constants/windowIcon";
import { AGENT_FOLLOW_KEY } from "@shared/agent/follow";
import { GLOBAL_STATE_DEFAULTS } from "@shared/types/state/globalState";
import { getSettingByKey, getSettingsByCategory, isSettingListed, shownSettingValue } from "./registry";
import { SettingValueType } from "./types";

describe("shownSettingValue", () => {
    const windowIcon = getSettingByKey(WINDOW_ICON_KEY)!;

    it("shows the default when nothing is stored", () => {
        expect(shownSettingValue(windowIcon, undefined)).toBe(WINDOW_ICON_DEFAULT);
    });

    it("shows a stored option as itself", () => {
        for (const id of WINDOW_ICON_IDS) {
            expect(shownSettingValue(windowIcon, id)).toBe(id);
        }
    });

    it("shows an app icon id no option carries as the option the main process wears for it", () => {
        // `default` is on every profile from before the Narra icon: conf wrote the default it
        // then was to disk. Shown raw, the dropdown printed the id itself.
        expect(shownSettingValue(windowIcon, "default")).toBe(WINDOW_ICON_DEFAULT);
        expect(shownSettingValue(windowIcon, "gone")).toBe(WINDOW_ICON_DEFAULT);
        expect(shownSettingValue(windowIcon, 42)).toBe(WINDOW_ICON_DEFAULT);
    });

    it("leaves a value alone for an entry that resolves nothing", () => {
        const theme = getSettingByKey("ui.themeMode")!;
        expect(theme.resolveStoredValue).toBeUndefined();
        expect(shownSettingValue(theme, "dark")).toBe("dark");
        expect(shownSettingValue(theme, undefined)).toBe(theme.defaultValue);
    });
});

describe("the follow row", () => {
    it("is an ordinary on/off preference in Agent access, on by default in the row and in the store", () => {
        const follow = getSettingByKey(AGENT_FOLLOW_KEY)!;
        expect(follow).toMatchObject({ category: "agent", type: SettingValueType.Boolean, defaultValue: true });
        // The Settings row reads its own default and the store writes the schema's; they must agree.
        expect(GLOBAL_STATE_DEFAULTS[AGENT_FOLLOW_KEY]).toBe(true);
        expect(shownSettingValue(follow, undefined)).toBe(true);
        expect(getSettingsByCategory("agent").map(setting => setting.key)).toEqual(["agent.access", AGENT_FOLLOW_KEY]);
    });
});

describe("the Team rows", () => {
    it("are absent until this machine is signed in to a Team server", () => {
        for (const key of ["ui.teamAvatar.visible", "ui.teamLatency.visible"]) {
            const row = getSettingsByCategory("appearance").find(setting => setting.key === key);
            expect(row, key).toBeDefined();
            expect(isSettingListed(row!, {})).toBe(false);
            expect(isSettingListed(row!, { [key]: { enabled: false } })).toBe(false);
            expect(isSettingListed(row!, { [key]: { enabled: true } })).toBe(true);
        }
        // Every other row stays, open or closed.
        expect(isSettingListed(getSettingByKey("ui.themeMode")!, {})).toBe(true);
    });
});

describe("the app icon row", () => {
    it("names every icon it offers through a translation, never by its id", () => {
        const windowIcon = getSettingByKey(WINDOW_ICON_KEY)!;
        expect(windowIcon.options).toEqual([...WINDOW_ICON_IDS]);
        expect(Object.keys(windowIcon.optionLabelKeys ?? {}).sort()).toEqual([...WINDOW_ICON_IDS].sort());
    });
});
