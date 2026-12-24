import { describe, expect, it } from "vitest";
import sidekick from "../../builtin-plugins/sidechat/manifest.json";
import { pluginAskerName, type AttributedPlugin } from "./pluginAttribution";

const SIDEKICK: AttributedPlugin = { pluginId: sidekick.id, builtIn: true, manifest: sidekick };

/** What the window calls a plugin from the store that gives itself `name`. */
function thirdParty(name: string | undefined, locale = "zh"): string {
    const plugin: AttributedPlugin = { pluginId: "com.example.helper", builtIn: false, manifest: { name } };
    return pluginAskerName(plugin.pluginId, [SIDEKICK, plugin], locale);
}

describe("what the approval window calls the plugin asking", () => {
    it("gives Studio's assistant its name in the interface language, with the other in brackets", () => {
        const named = (locale: string | undefined): string => pluginAskerName(sidekick.id, [SIDEKICK], locale);
        expect(named("zh")).toBe("侧栏助手（Sidekick）");
        expect(named("zh-Hant")).toBe("側邊欄助手（Sidekick）");
        expect(named("ja")).toBe("サイドキック（Sidekick）");
        // One name, said once.
        expect(named("en")).toBe("Sidekick");
        expect(named(undefined)).toBe("Sidekick");
    });

    it("gives any other plugin the name in its manifest", () => {
        expect(thirdParty("Steam Achievements")).toBe("Steam Achievements");
        expect(thirdParty("Sidekick for Git")).toBe("Sidekick for Git");
        // Not its translations: the brackets and the second name are for Studio's own.
        const plugin: AttributedPlugin = {
            pluginId: "com.example.helper",
            builtIn: false,
            manifest: { name: "Helper", localized: { zh: { name: "侧栏助手" } } },
        };
        expect(pluginAskerName(plugin.pluginId, [SIDEKICK, plugin], "zh")).toBe("Helper");
    });

    it("lets no other plugin be called what Studio's assistant is, in any language or spelling", () => {
        for (const name of [
            "Sidekick", "SIDEKICK", " side-kick ", "Ｓｉｄｅｋｉｃｋ", "Side\u200Bkick",
            "侧栏助手", "側邊欄助手", "サイドキック",
            "侧栏助手（Sidekick）", "侧栏助手 (Sidekick)", "Sidekick（侧栏助手）", "サイドキック（Sidekick）",
            "NarraLeaf Studio", "", undefined,
        ]) {
            for (const locale of ["zh", "zh-Hant", "ja", "en"]) {
                expect(thirdParty(name, locale), String(name)).toBe("com.example.helper");
            }
        }
    });
});
