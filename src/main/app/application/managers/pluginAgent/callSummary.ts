/**
 * One line saying what a tool call names, for the window that asks the author about it.
 *
 * The author decides whether a change may be made from the tool's title and the things the call
 * names, not from a JSON blob. This picks the arguments that name something - a scene, a page, a
 * character, an asset - and leaves the ones that are bookkeeping.
 *
 * Pure, and written for untrusted input: every value is truncated and nothing is evaluated.
 *
 * Comments in English per project convention.
 */

/** Arguments that say how to call a tool rather than what the call is about. */
const BOOKKEEPING = new Set(["project", "baseRevision", "dryRun", "confirmSwitch", "reason", "timeoutMs"]);

/** How many arguments a line names. Past this the line is a list nobody reads in a small window. */
const MOST_NAMED = 4;

/** How long one value may be before it is cut. */
const VALUE_MAX = 48;

/** One value as the author reads it: text for a string, a compact form for anything else. */
function readable(value: unknown): string {
    if (typeof value === "string") {
        // A `.story` source carries `⟦…⟧` anchors: row and scene ids the model writes back so the
        // write lands on the same rows. They are bookkeeping, and an id is not something the author
        // reads, so the line names the scene without them.
        return value.replace(/\s*⟦[^⟧\n]*⟧/g, "");
    }
    if (typeof value === "number" || typeof value === "boolean" || value === null) {
        return String(value);
    }
    if (Array.isArray(value)) {
        return `${value.length} items`;
    }
    return "…";
}

function cut(text: string): string {
    // One line, whatever the value holds: a line break here would split the sentence in the window.
    const flat = text.replace(/\s+/g, " ").trim();
    return flat.length > VALUE_MAX ? `${flat.slice(0, VALUE_MAX - 1)}…` : flat;
}

/**
 * The line for one call's arguments, or an empty string when it names nothing.
 *
 * Values are taken as the plugin's own agent gave them and shown verbatim: this is a summary of
 * what the call names, not a second place that decides whether the call is allowed.
 */
export function summarizeCallArgs(args: Record<string, unknown> | undefined): string {
    if (!args || typeof args !== "object") {
        return "";
    }
    const named = Object.entries(args)
        .filter(([key, value]) => !BOOKKEEPING.has(key) && value !== undefined && value !== null && value !== "")
        .slice(0, MOST_NAMED)
        .map(([key, value]) => `${key}: ${cut(readable(value))}`);
    return named.join(" · ");
}

/** How much of one call's arguments an approval card is handed. */
export const CALL_DETAIL_MAX_CHARS = 12_000;

function detailValue(value: unknown): string {
    if (typeof value === "string") {
        return value === "" ? '""' : value;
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
 * The proposed arguments as the approval card shows them: readable text for a string, pretty JSON
 * for anything else, leaving out the project path already named above it. The whole preview is
 * capped so a large document cannot make the card unusable.
 *
 * This is for display only. Nothing here is evaluated or parsed again.
 */
export function formatCallDetail(args: Record<string, unknown> | undefined): string {
    if (!args || typeof args !== "object") {
        return "";
    }
    const sections: string[] = [];
    let remaining = CALL_DETAIL_MAX_CHARS;
    for (const [key, value] of Object.entries(args)) {
        if (key === "project" || value === undefined || remaining <= 0) {
            continue;
        }
        const prefix = `${key}:\n`;
        const separator = sections.length > 0 ? 2 : 0;
        if (separator + prefix.length + 1 >= remaining) {
            sections.push(`${(separator ? "\n\n" : "") + prefix}`.slice(0, Math.max(0, remaining - 1)) + "…");
            remaining = 0;
            break;
        }
        const room = remaining - separator - prefix.length;
        const rendered = detailValue(value);
        const shown = rendered.length > room
            ? `${rendered.slice(0, Math.max(0, room - 1))}…`
            : rendered;
        sections.push(`${separator ? "\n\n" : ""}${prefix}${shown}`);
        remaining -= separator + prefix.length + shown.length;
        if (shown.endsWith("…") && shown.length !== rendered.length) {
            break;
        }
    }
    return sections.join("").trimEnd();
}
