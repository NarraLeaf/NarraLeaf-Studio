/**
 * Reading a definition that a plugin's frame sent, one named field at a time.
 *
 * What arrives from a frame is plain data, and that is all the channel promises about it: a
 * `label` may be an object, an `order` a word, a `key` a number. Studio's registries were written
 * for definitions its own code and its type checker produced, and they keep what they are given -
 * so a definition passed along as it came would put those values where every bar, menu and
 * keypress reads them, and the failure would land on whatever read them next, not on the plugin
 * that sent them.
 *
 * So nothing is passed along as it came. Each kind of definition is built again in `host.ts`
 * from the fields named there, each read through here: a field of the wrong type refuses the
 * registration, saying which field of what, and a field that is not named is not copied.
 *
 * `null` and a missing field are the same thing here: nothing was said.
 */

export type DefinitionFields = {
    text(key: string): string | undefined;
    requiredText(key: string): string;
    flag(key: string): boolean | undefined;
    /** A finite number. */
    number(key: string): number | undefined;
    textOrNumber(key: string): string | number | undefined;
    oneOf<T extends string>(key: string, allowed: readonly T[]): T | undefined;
    requiredOneOf<T extends string>(key: string, allowed: readonly T[]): T;
    /** A list of text. */
    texts(key: string): string[] | undefined;
    requiredTexts(key: string): string[];
    list(key: string): unknown[] | undefined;
    record(key: string): Record<string, unknown> | undefined;
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

/**
 * @param whose How the definition is named in a refusal, in the possessive: "An action's".
 */
export function definitionFields(source: Record<string, unknown>, whose: string): DefinitionFields {
    const said = (key: string): unknown => {
        // An own field only: nothing is read that the sender did not put there.
        const value = Object.hasOwn(source, key) ? source[key] : undefined;
        return value === null ? undefined : value;
    };
    const refuse = (key: string, expected: string): never => {
        throw new TypeError(`${whose} \`${key}\` must be ${expected}`);
    };
    const required = <T,>(key: string, value: T | undefined, expected: string): T => (
        value === undefined ? refuse(key, expected) : value
    );

    const text = (key: string): string | undefined => {
        const value = said(key);
        return value === undefined || typeof value === "string" ? value : refuse(key, "text");
    };
    const oneOf = <T extends string>(key: string, allowed: readonly T[]): T | undefined => {
        const value = said(key);
        if (value === undefined) {
            return undefined;
        }
        const found = allowed.find(candidate => candidate === value);
        return found ?? refuse(key, `one of ${allowed.map(candidate => `"${candidate}"`).join(", ")}`);
    };
    const list = (key: string): unknown[] | undefined => {
        const value = said(key);
        return value === undefined || Array.isArray(value) ? value : refuse(key, "a list");
    };
    const texts = (key: string): string[] | undefined => {
        const value = list(key);
        if (value !== undefined && !value.every(item => typeof item === "string")) {
            return refuse(key, "a list of text");
        }
        return value as string[] | undefined;
    };

    return {
        text,
        requiredText: key => required(key, text(key), "text"),
        flag: key => {
            const value = said(key);
            return value === undefined || typeof value === "boolean" ? value : refuse(key, "true or false");
        },
        number: key => {
            const value = said(key);
            return value === undefined || (typeof value === "number" && Number.isFinite(value)) ? value : refuse(key, "a number");
        },
        textOrNumber: key => {
            const value = said(key);
            return value === undefined || typeof value === "string" || (typeof value === "number" && Number.isFinite(value))
                ? value
                : refuse(key, "text or a number");
        },
        oneOf,
        requiredOneOf: (key, allowed) => required(key, oneOf(key, allowed), `one of ${allowed.map(candidate => `"${candidate}"`).join(", ")}`),
        texts,
        requiredTexts: key => required(key, texts(key), "a list of text"),
        list,
        record: key => {
            const value = said(key);
            return value === undefined || isRecord(value) ? value : refuse(key, "an object");
        },
    };
}

/** The same object without the fields nothing was said for, so a registry sees them as absent. */
export function withoutUnsaid<T extends Record<string, unknown>>(definition: T): T {
    for (const key of Object.keys(definition)) {
        if (definition[key] === undefined) {
            delete definition[key];
        }
    }
    return definition;
}
