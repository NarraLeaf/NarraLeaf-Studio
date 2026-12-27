import type { TranslationKey, Translator } from "../i18n";
import { AGENT_TOOLS_BY_NAME } from "./tools";

/**
 * A tool's title in the interface language.
 *
 * A tool's *name* is what a model calls and is English forever; its *title* is what the author
 * reads - in the Agent log, in the Sidekick panel's tool rows, and in the window that asks before
 * a write - so it follows the interface language. A catalog that lacks the key (a tool added to the
 * table before its translations, or a third-party plugin's tool, which has no catalog at all) falls
 * back to the table's English title, then to the name itself.
 */
export function agentToolTitle(translator: Pick<Translator, "t" | "has">, tool: string): string {
    const key = `workspace.agent.tool.${tool}`;
    return translator.has(key) ? translator.t(key as TranslationKey) : AGENT_TOOLS_BY_NAME.get(tool)?.title ?? tool;
}
