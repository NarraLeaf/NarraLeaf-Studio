/**
 * Records a team server has been sent and has not confirmed yet.
 *
 * ## Why this exists
 *
 * In a team project an edit does not land when it is made: the owning service states the record as
 * it would now read and hands it to the server, and the document changes when the server's effect
 * comes back. Every one of those services builds the record it states from its own copy - which is
 * the server's copy as it last came back. So a second edit to the same record made before the first
 * one's effect arrives (two fields set in one agent call, the second half of one gesture, two quick
 * keystrokes in two fields) is built without the first, and states the record without it; the server
 * keeps whichever came last, and the first edit is gone with nothing reporting it.
 *
 * This is the missing piece: each service notes the record it stated, and builds the next edit to that
 * record on top of it until the server's copy reads the same - the effect has landed - or the wait
 * runs out. A refused edit never lands, and that expiry is what stops it being built on for ever.
 */

/** How long a stated record stands as the base of the next edit while its effect has not come back. */
export const IN_FLIGHT_RECORD_MS = 10_000;

type Held<T> = { record: T; at: number; created: boolean };

export class InFlightRecords<T> {
    private readonly held = new Map<string, Held<T>>();

    /**
     * Note the record just stated for `id`. `created` says the record is new, so its absence from
     * the server's copy means "not back yet" rather than "gone".
     */
    public note(id: string, record: T, options: { created?: boolean } = {}): void {
        this.held.set(id, { record: structuredClone(record), at: Date.now(), created: options.created === true });
    }

    /** Forget everything - the sink went, or came. */
    public clear(): void {
        this.held.clear();
    }

    /**
     * The record an edit to `id` should start from: the one last stated, while it has neither landed
     * nor expired, else `current` - the server's copy as it stands here.
     */
    public base(id: string, current: T | undefined): T | undefined {
        return this.pending(id, current) ?? current;
    }

    /** Whether a record stated for `id` is still on its way. */
    public isInFlight(id: string, current: T | undefined): boolean {
        return this.pending(id, current) !== undefined;
    }

    private pending(id: string, current: T | undefined): T | undefined {
        const held = this.held.get(id);
        if (!held) {
            return undefined;
        }
        const landed = current === undefined ? !held.created : sameRecord(current, held.record);
        if (landed || Date.now() - held.at >= IN_FLIGHT_RECORD_MS) {
            this.held.delete(id);
            return undefined;
        }
        return held.record;
    }
}

/** Two JSON records alike field for field, whatever order their keys were written in. */
export function sameRecord(left: unknown, right: unknown): boolean {
    return stableJson(left) === stableJson(right);
}

/**
 * JSON with every object's keys sorted and `undefined` properties left out - the two ways one record
 * can be spelt twice. Not the canonical encoder: that refuses an `undefined` property by name, and a
 * record built with `{ ...rest, groupId: undefined }` is an ordinary thing for a mutator to hold.
 */
function stableJson(value: unknown): string {
    if (Array.isArray(value)) {
        return `[${value.map(item => (item === undefined ? "null" : stableJson(item))).join(",")}]`;
    }
    if (value !== null && typeof value === "object") {
        const record = value as Record<string, unknown>;
        return `{${Object.keys(record)
            .filter(key => record[key] !== undefined)
            .sort()
            .map(key => `${JSON.stringify(key)}:${stableJson(record[key])}`)
            .join(",")}}`;
    }
    return JSON.stringify(value) ?? "null";
}

/**
 * `onto` with the edit that turned `from` into `to` laid over it.
 *
 * For a service whose edits are made on the server's copy of a record (a setter on a live object)
 * rather than built from a base it chose: the edit is whatever differs between `from` and `to`, and
 * it is carried onto the record still in flight. Objects are walked key by key; anything else (an
 * array, a value) is taken from `to` whole where it differs. A key `to` no longer has is removed.
 */
export function rebaseRecord<T>(onto: T, from: T, to: T): T {
    return rebaseValue(onto, from, to) as T;
}

function rebaseValue(onto: unknown, from: unknown, to: unknown): unknown {
    if (sameRecord(from ?? null, to ?? null)) {
        return structuredClone(onto);
    }
    if (!isPlainObject(from) || !isPlainObject(to) || !isPlainObject(onto)) {
        return structuredClone(to);
    }
    const result: Record<string, unknown> = structuredClone(onto);
    for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
        if (sameRecord(from[key] ?? null, to[key] ?? null) && (from[key] === undefined) === (to[key] === undefined)) {
            continue;
        }
        if (to[key] === undefined) {
            delete result[key];
        } else {
            result[key] = rebaseValue(result[key], from[key], to[key]);
        }
    }
    return result;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
