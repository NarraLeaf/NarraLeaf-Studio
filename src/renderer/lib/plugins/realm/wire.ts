/**
 * What may cross between Studio's page and a plugin's own realm, and how.
 *
 * A plugin realm is a sandboxed frame: the two sides share no objects, only messages. Everything a
 * plugin passes to Studio, and everything Studio passes back, goes through {@link encodeWire} on
 * the way out and {@link decodeWire} on the way in. The result is structured-cloneable data in
 * which the three things a message cannot carry have been replaced by markers:
 *
 *  - a **function** becomes a handle. The receiver gets a stub that asks the sender to run it and
 *    answers with a promise. Nothing of the function itself crosses.
 *  - an **AbortSignal** becomes a handle the sender aborts by message.
 *  - an **Error** becomes its name and message.
 *
 * Everything else is either plain data or refused. Refusing matters as much as carrying: a React
 * element, a DOM node or a class instance reaching the other side by reference is exactly what a
 * realm of its own exists to prevent, so those throw here, naming where in the value they sat,
 * rather than failing later as a `DataCloneError` that names nothing.
 *
 * This module is loaded on both sides, so it imports nothing from Studio.
 */

/** The key that marks an object as one of this module's own, rather than the sender's data. */
const MARK = "__nlsWire";

const MAX_DEPTH = 64;

/**
 * How many values one message may hold when nobody says otherwise: every object, every list and
 * every entry of either counts as one.
 *
 * The count is taken while decoding, which is the work the receiving page does for whoever sent
 * the message. Studio's page decodes what a plugin sends, so the default is what Studio is
 * willing to walk for one message of a plugin's; a plugin's own frame, which decodes Studio's
 * catalogues, asks for more.
 */
export const WIRE_DEFAULT_MAX_VALUES = 250_000;

/**
 * What a plugin's frame allows a message of Studio's. Not a defence - the frame has nothing to
 * defend from Studio - only a number large enough for the catalogues of any project.
 */
export const WIRE_FROM_STUDIO_MAX_VALUES = 20_000_000;

export type WireDecodeLimits = {
    /** In place of {@link WIRE_DEFAULT_MAX_VALUES}. */
    maxValues?: number;
};

type FunctionMarker = { [MARK]: "fn"; id: number };
type SignalMarker = { [MARK]: "signal"; id: number; aborted: boolean };
type ErrorMarker = { [MARK]: "error"; name: string; message: string };
/** A sender's object that happens to own a key named {@link MARK}; carried inside so it stays data. */
type EscapedMarker = { [MARK]: "object"; value: Record<string, unknown> };
type Marker = FunctionMarker | SignalMarker | ErrorMarker | EscapedMarker;

export class RealmWireError extends Error {
    constructor(message: string, public readonly path: string) {
        super(`${message} (at ${path || "the value itself"})`);
        this.name = "RealmWireError";
    }
}

/** What an endpoint supplies so values can name its functions and signals. */
export type WireExports = {
    /** A stable id for a local function, registered on first use. */
    exportFunction(fn: (...args: unknown[]) => unknown): number;
    /** A stable id for a local signal; the endpoint tells the other side when it aborts. */
    exportSignal(signal: AbortSignal): number;
};

/** What an endpoint supplies so markers can be turned back into something callable. */
export type WireImports = {
    /** A stub for the other side's function `id`. The same id always yields the same stub. */
    importFunction(id: number): (...args: unknown[]) => unknown;
    /** A local signal mirroring the other side's signal `id`. */
    importSignal(id: number, aborted: boolean): AbortSignal;
};

function isPlainObject(value: object): value is Record<string, unknown> {
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

/**
 * Values the structured clone algorithm carries whole and that hold no functions of their own.
 * A `Map` or `Set` is on the list for what it is; a function inside one is not looked for, and
 * `postMessage` refuses it.
 */
function isCloneableLeaf(value: object): boolean {
    return value instanceof Date
        || value instanceof RegExp
        || value instanceof ArrayBuffer
        || ArrayBuffer.isView(value)
        || value instanceof Map
        || value instanceof Set
        || (typeof Blob !== "undefined" && value instanceof Blob);
}

function describe(value: object): string {
    const name = (value as { constructor?: { name?: unknown } }).constructor?.name;
    return typeof name === "string" && name ? name : "an object with a prototype";
}

export function encodeWire(value: unknown, exports: WireExports, path = ""): unknown {
    return encode(value, exports, path, new Set(), 0);
}

function encode(value: unknown, exports: WireExports, path: string, ancestors: Set<object>, depth: number): unknown {
    if (value === null || value === undefined) {
        return value;
    }
    switch (typeof value) {
        case "string":
        case "number":
        case "boolean":
        case "bigint":
            return value;
        case "symbol":
            throw new RealmWireError("A symbol cannot cross to another realm", path);
        case "function":
            return { [MARK]: "fn", id: exports.exportFunction(value as (...args: unknown[]) => unknown) } satisfies FunctionMarker;
        default:
            break;
    }
    const object = value as object;
    if (depth > MAX_DEPTH) {
        throw new RealmWireError("The value is nested too deeply to cross to another realm", path);
    }
    if (ancestors.has(object)) {
        throw new RealmWireError("A value that contains itself cannot cross to another realm", path);
    }
    if (typeof AbortSignal !== "undefined" && object instanceof AbortSignal) {
        return { [MARK]: "signal", id: exports.exportSignal(object), aborted: object.aborted } satisfies SignalMarker;
    }
    if (object instanceof Error) {
        return { [MARK]: "error", name: object.name, message: object.message } satisfies ErrorMarker;
    }
    if (isCloneableLeaf(object)) {
        return object;
    }
    ancestors.add(object);
    try {
        if (Array.isArray(object)) {
            return object.map((item, index) => encode(item, exports, `${path}[${index}]`, ancestors, depth + 1));
        }
        if (!isPlainObject(object)) {
            throw new RealmWireError(`${describe(object)} cannot cross to another realm; pass plain data`, path);
        }
        if ("$$typeof" in object) {
            // A React element is a plain object as far as its prototype goes, and would be carried
            // as a tree of handles to component functions that mean nothing on the other side.
            throw new RealmWireError("A React element cannot cross to another realm", path);
        }
        const encoded: Record<string, unknown> = {};
        for (const key of Object.keys(object)) {
            // Reading the property runs a getter, which is how `get title()` and the like cross:
            // as the value they answer with now.
            encoded[key] = encode(object[key], exports, path ? `${path}.${key}` : key, ancestors, depth + 1);
        }
        return Object.hasOwn(object, MARK)
            ? { [MARK]: "object", value: encoded } satisfies EscapedMarker
            : encoded;
    } finally {
        ancestors.delete(object);
    }
}

function readMarker(object: Record<string, unknown>): Marker | null {
    if (!Object.hasOwn(object, MARK)) {
        return null;
    }
    const kind = object[MARK];
    if (kind === "fn" && Number.isSafeInteger(object.id)) {
        return object as FunctionMarker;
    }
    if (kind === "signal" && Number.isSafeInteger(object.id) && typeof object.aborted === "boolean") {
        return object as SignalMarker;
    }
    if (kind === "error" && typeof object.name === "string" && typeof object.message === "string") {
        return object as ErrorMarker;
    }
    // A plain object and nothing else: anything the structured clone carries whole - bytes, a
    // `Map` - is not what the sender's encoder wraps, and would be walked here key by key.
    if (kind === "object" && typeof object.value === "object" && object.value !== null && !Array.isArray(object.value)
        && isPlainObject(object.value)) {
        return object as EscapedMarker;
    }
    throw new RealmWireError("A malformed marker arrived from the other realm", "");
}

/** What one call to {@link decodeWire} has left to spend, and what it has already walked. */
type DecodeState = {
    imports: WireImports;
    remaining: number;
    /**
     * Every object and list walked so far. A message is a tree by the time the sender's encoder
     * is done with it; one that names the same object twice was not made by it, and walking each
     * mention would cost the receiver work the sender never did - a few dozen objects that hold
     * each other twice over unfold into millions.
     */
    seen: Set<object>;
};

function spend(state: DecodeState, count: number): void {
    state.remaining -= count;
    if (state.remaining < 0) {
        throw new RealmWireError("The value from the other realm holds more than one message may", "");
    }
}

/**
 * @param limits How much one message may hold. Left out on Studio's side, where the message is a
 *   plugin's; see {@link WIRE_DEFAULT_MAX_VALUES}.
 */
export function decodeWire(value: unknown, imports: WireImports, limits: WireDecodeLimits = {}): unknown {
    const state: DecodeState = {
        imports,
        remaining: limits.maxValues ?? WIRE_DEFAULT_MAX_VALUES,
        seen: new Set(),
    };
    return decode(value, state, 0);
}

function decode(value: unknown, state: DecodeState, depth: number): unknown {
    spend(state, 1);
    if (value === null || typeof value !== "object") {
        if (typeof value === "function" || typeof value === "symbol") {
            // Unreachable through postMessage; a same-realm transport must not smuggle one in.
            throw new RealmWireError("A live value arrived where only data may", "");
        }
        return value;
    }
    if (depth > MAX_DEPTH) {
        throw new RealmWireError("The value from the other realm is nested too deeply", "");
    }
    if (isCloneableLeaf(value)) {
        return value;
    }
    if (state.seen.has(value)) {
        throw new RealmWireError("A value arrived from the other realm that holds the same object twice", "");
    }
    state.seen.add(value);
    if (Array.isArray(value)) {
        return decodeList(value, state, depth);
    }
    if (!isPlainObject(value)) {
        throw new RealmWireError("A live object arrived where only data may", "");
    }
    const marker = readMarker(value);
    if (marker) {
        switch (marker[MARK]) {
            case "fn":
                return state.imports.importFunction(marker.id);
            case "signal":
                return state.imports.importSignal(marker.id, marker.aborted);
            case "error": {
                const error = new Error(marker.message);
                error.name = marker.name;
                return error;
            }
            case "object":
                if (state.seen.has(marker.value)) {
                    throw new RealmWireError("A value arrived from the other realm that holds the same object twice", "");
                }
                state.seen.add(marker.value);
                return decodeProperties(marker.value, state, depth);
        }
    }
    return decodeProperties(value, state, depth);
}

function decodeList(source: unknown[], state: DecodeState, depth: number): unknown[] {
    const length = source.length;
    // Checked before the first entry is read. A list's length is one number in the message,
    // whatever it claims, so a claim of twenty million is refused here rather than counted to.
    if (length > state.remaining) {
        spend(state, length);
    }
    const decoded: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
        // The sender's encoder fills every place; a gap is a length with nothing behind it.
        if (!Object.hasOwn(source, index)) {
            throw new RealmWireError("A list arrived from the other realm with places left empty", "");
        }
        decoded.push(decode(source[index], state, depth + 1));
    }
    return decoded;
}

function decodeProperties(source: Record<string, unknown>, state: DecodeState, depth: number): Record<string, unknown> {
    const decoded: Record<string, unknown> = {};
    for (const key of Object.keys(source)) {
        // `__proto__` as an own data key would otherwise set the prototype of `decoded`.
        Object.defineProperty(decoded, key, {
            value: decode(source[key], state, depth + 1),
            enumerable: true,
            writable: true,
            configurable: true,
        });
    }
    return decoded;
}
