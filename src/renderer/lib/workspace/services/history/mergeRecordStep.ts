import { mergeIds } from "@shared/story/storyStructureStep";

type Fields = Record<string, unknown>;

/**
 * Take a table of records - by id - from one side of an undo step to the other, changing only what
 * the step changed.
 *
 * For a table two stacks edit: the project's variables and save fields are captured into the step of
 * whichever blueprint, or of the variables panel, touched them, so writing a step's side back whole
 * would take back every variable made or edited from anywhere else since. A record or a field that
 * has moved on since the step keeps its newer value.
 *
 * Returns `current` itself when nothing changes, so a caller can skip the write.
 */
export function mergeRecordStep<T extends object>(
    current: Record<string, T>,
    from: Record<string, T>,
    to: Record<string, T>,
): Record<string, T> {
    const next: Record<string, T> = { ...current };
    let changed = false;
    for (const id of new Set([...Object.keys(from), ...Object.keys(to)])) {
        const before = from[id];
        const target = to[id];
        const now = current[id];
        if (same(before, target)) {
            continue;
        }
        if (!before) {
            if (!now) {
                next[id] = copy(target);
                changed = true;
            }
            continue;
        }
        if (!now) {
            continue;
        }
        if (!target) {
            delete next[id];
            changed = true;
            continue;
        }
        const merged = copy(now) as unknown as Fields;
        for (const key of new Set([...Object.keys(before), ...Object.keys(target)])) {
            const was = (before as Fields)[key];
            const goal = (target as Fields)[key];
            if (same(was, goal) || !same(merged[key], was)) {
                continue;
            }
            if (goal === undefined) {
                delete merged[key];
            } else {
                merged[key] = copy(goal);
            }
            changed = true;
        }
        next[id] = merged as unknown as T;
    }
    if (!changed) {
        return current;
    }
    // A record that comes back returns to its place in the table, not to the end of it.
    const order = mergeIds(Object.keys(current), Object.keys(from), Object.keys(to));
    return Object.fromEntries([...order, ...Object.keys(next)].flatMap(id => next[id] ? [[id, next[id]]] : []));
}

function same(left: unknown, right: unknown): boolean {
    return left === right || JSON.stringify(left) === JSON.stringify(right);
}

function copy<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}
