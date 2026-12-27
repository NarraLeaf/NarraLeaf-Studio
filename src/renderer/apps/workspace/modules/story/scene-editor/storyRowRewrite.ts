import type { StoryBlock } from "@shared/types/story";
import { getCommandSpec } from "./commands/registry";
import { parseCommandLine } from "./storyCommandParser";
import { resolveCommandLine, type StoryCommandContext } from "./storyCommandResolution";
import { rewritesRowInPlace } from "./storySceneBlockUtils";

/**
 * A committed command row, edited as its line.
 *
 * A row says less than it holds: its line prints the parameters a command line has words for, while
 * the inspector writes fields no line spells - a look's per-layer parts, a motion's keyframes, a
 * voice binding. Building the edited line alone gives a payload without any of those, so committing
 * a one-word change dropped them, and nothing on the row had ever shown they were there.
 *
 * So the line the row printed before the edit is built as well, and the difference between the two
 * builds is what the author changed. Only that goes onto the row's own payload.
 */
export function rewriteRowFromLine(input: {
    row: StoryBlock;
    /** The line the row printed when it was opened, in canonical `/` form. */
    before: string;
    /** The edited line, already built. */
    built: StoryBlock;
    /** The edited line's command, by id. */
    commandId: string;
    /** The ids the build above was given, in order, so both builds name their parts alike. */
    builtIds: readonly string[];
    generateId: () => string;
    context: StoryCommandContext;
}): StoryBlock {
    const { row, built } = input;
    const taken = { ...built, id: row.id, parentId: row.parentId };
    if (!rewritesRowInPlace(row, built)) {
        return built;
    }
    const baseline = buildBaseline(input);
    if (!baseline || baseline.kind !== built.kind || !("payload" in baseline) || !("payload" in built) || !("payload" in row)) {
        return taken;
    }
    return { ...taken, payload: applyChanges(row.payload, baseline.payload, built.payload) } as StoryBlock;
}

/**
 * What a name on the line may refer to while `row` is the one being edited: everything but the
 * variable the row itself declares. With it in, `/local gold 0` edited to `/local gold 5` was a
 * second `gold`, and the declaration turned into a draft.
 */
export function contextForRowLine(context: StoryCommandContext, row: StoryBlock | null | undefined): StoryCommandContext {
    if (row?.kind !== "declaration") {
        return context;
    }
    return { ...context, variables: context.variables.filter(entry => entry.ref.variableId !== row.id) };
}

/**
 * The row's own line, built as the edited one was. Null when it cannot be, or when the edit changed
 * the command itself: a `/hide` made out of a `/show` keeps nothing the `/show` was holding.
 */
function buildBaseline(input: Parameters<typeof rewriteRowFromLine>[0]): StoryBlock | null {
    const line = parseCommandLine(input.before);
    if (line.kind !== "command" || !line.def || line.def.commandId !== input.commandId) {
        return null;
    }
    const spec = getCommandSpec(line.def.commandId);
    if (!spec?.build) {
        return null;
    }
    let next = 0;
    try {
        // Unresolved names are let through: a row whose asset is gone is one the author opens in
        // order to fix, and the argument simply counts as one the edit adds.
        const { args } = resolveCommandLine(line, input.context);
        return spec.build(args, { generateId: () => input.builtIds[next++] ?? input.generateId(), context: input.context });
    } catch {
        return null;
    }
}

type Fields = Record<string, unknown>;

function isRecord(value: unknown): value is Fields {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether two values are different variants of a union, whose fields do not carry over. */
function changesKind(from: Fields, to: Fields): boolean {
    return from.kind !== to.kind || from.type !== to.type;
}

/** `current`, with what differs between `from` and `to` written over it. */
export function applyChanges(current: unknown, from: unknown, to: unknown): unknown {
    if (JSON.stringify(from) === JSON.stringify(to)) {
        return current;
    }
    if (Array.isArray(current) && Array.isArray(from) && Array.isArray(to) && current.length === from.length && from.length === to.length) {
        return current.map((item, index) => applyChanges(item, from[index], to[index]));
    }
    if (!isRecord(current) || !isRecord(from) || !isRecord(to) || changesKind(from, to)) {
        return to;
    }
    const merged: Fields = { ...current };
    for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
        const value = applyChanges(current[key], from[key], to[key]);
        if (value === undefined) {
            delete merged[key];
        } else {
            merged[key] = value;
        }
    }
    return merged;
}
