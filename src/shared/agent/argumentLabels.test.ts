import { describe, expect, it } from "vitest";
import { createTranslator } from "../i18n";
import { AGENT_TOOLS_BY_NAME } from "./tools";

/**
 * The approval window prints each argument of a call under a name an author can read. A tool that
 * gains an argument without one shows the word the model used.
 */
describe("the arguments of tools that write", () => {
    it("have a name in every interface language", () => {
        const missing: string[] = [];
        for (const locale of ["en", "zh", "zh-Hant", "ja"]) {
            const translator = createTranslator(locale);
            for (const tool of AGENT_TOOLS_BY_NAME.values()) {
                if (!tool.write) continue;
                for (const argument of Object.keys((tool.inputSchema as { properties?: object }).properties ?? {})) {
                    if (!translator.has(`workspace.agent.confirm.argument.${argument}`)) missing.push(`${locale} ${tool.name}.${argument}`);
                }
            }
        }
        expect(missing).toEqual([]);
    });
});
