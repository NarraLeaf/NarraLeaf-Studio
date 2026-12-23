import type { AgentAccessChangeEntry } from "@shared/types/agentAccess";

/**
 * What a tool call would change, for the window that asks the author about it.
 *
 * The author decides from the tool's title, the folder it lands in and the arguments it runs with.
 * This lists the arguments, every one and each in full. An earlier version handed the window one
 * line naming a few of them and a preview cut at a fixed length, and the call then ran with
 * arguments nobody had been shown: a change whose first twelve thousand characters were a comment
 * read as a comment.
 *
 * So there is no cap here and no choosing which arguments matter. A long change is long in the
 * window, where it scrolls.
 *
 * Pure, and written for untrusted input: nothing is evaluated, and a value that cannot be
 * serialised is listed as the text JavaScript gives it rather than dropped.
 *
 * Comments in English per project convention.
 */

/** One value as text: a string as itself, anything else as indented JSON. */
function valueText(value: unknown): string {
    if (typeof value === "string") {
        return value;
    }
    if (typeof value === "number" || typeof value === "boolean" || value === null) {
        return String(value);
    }
    try {
        return JSON.stringify(value, null, 2) ?? String(value);
    } catch {
        return String(value);
    }
}

/**
 * The arguments of one call as the window lists them, in the order the call gave them.
 *
 * `omit` names arguments the window already shows in a form of its own - the project, which main
 * sets to the asking window's folder whatever the call said, and which the window prints in full
 * above the list. An argument that is `undefined` is not sent to the tool and is not listed.
 */
export function describeCallChange(
    args: Record<string, unknown> | undefined,
    omit: readonly string[] = [],
): AgentAccessChangeEntry[] {
    if (!args || typeof args !== "object") {
        return [];
    }
    const entries: AgentAccessChangeEntry[] = [];
    for (const [name, value] of Object.entries(args)) {
        if (value === undefined || omit.includes(name)) {
            continue;
        }
        entries.push({ name, value: valueText(value) });
    }
    return entries;
}
