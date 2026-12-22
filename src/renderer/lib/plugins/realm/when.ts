/**
 * `when`, as a plugin writes it: an expression over named values, which Studio evaluates.
 *
 * Studio's own code says when an action is offered with a function - `when: focus => ...` - that
 * the window calls, synchronously, every time it draws a menu or hears a key. A plugin in a frame
 * of its own cannot be asked that way: the answer would be a message away. So a plugin states the
 * condition as text, once, and keeps the values it depends on up to date:
 *
 *     when: "focus.area == 'editor' && notes.hasSelection"
 *     app.services.ui.context.set("notes.hasSelection", true)
 *
 * The condition is then Studio's to evaluate, at the moment it needs the answer, from values it
 * already holds. Nothing about the answer travels back: a plugin cannot use an expression to
 * learn what the author has focused.
 *
 * The language is a small part of the one VS Code uses for the same purpose:
 *
 *     expression := or
 *     or         := and ( "||" and )*
 *     and        := unary ( "&&" unary )*
 *     unary      := "!" unary | "(" or ")" | comparison
 *     comparison := operand ( ( "==" | "!=" ) operand )?
 *     operand    := key | 'text' | "text" | number | true | false
 *
 * A key that was never set is absent: false on its own, equal to nothing but another absent key.
 * `==` compares without converting, so `count == '2'` is false when `count` is the number 2.
 *
 * Pure, and bundled into the frame as well as the page, so a mistake in an expression is thrown
 * where the plugin wrote it rather than reported from the other side of a channel.
 */

export type WhenValue = string | number | boolean;

/** Answers a key with its value, or `undefined` when nothing has set it. */
export type WhenRead = (key: string) => WhenValue | undefined;

/** A parsed expression. */
export type WhenExpression = (read: WhenRead) => boolean;

/** The longest expression taken. Long enough for any condition a person would write by hand. */
export const WHEN_MAX_LENGTH = 500;
/** How deep parentheses and negations may nest. */
const WHEN_MAX_DEPTH = 32;
/** How many keys one plugin may hold. */
export const WHEN_MAX_KEYS = 64;
/** The longest text a key may hold. */
export const WHEN_MAX_TEXT = 200;

/**
 * The keys Studio answers itself. A plugin reads them and cannot set them.
 *
 *  - `focus.area`: the part of the window the author is working in - `left-panel`, `right-panel`,
 *    `bottom-panel`, `editor`, `editor-tabs`, `action-bar`, `dialog` or `none`.
 *  - `focus.target`: the id of the panel or the editor tab in it, when there is one.
 *  - `workspace.frozen`: whether the project is frozen, as `app.services.workspace.frozen` says.
 */
export const WHEN_STUDIO_KEYS = ["focus.area", "focus.target", "workspace.frozen"] as const;
/** Everything under these belongs to Studio, the keys above and any added later. */
export const WHEN_RESERVED_PREFIXES = ["focus.", "workspace.", "studio."] as const;

const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.]{0,63}$/;

export class WhenSyntaxError extends Error {
    public constructor(source: string, position: number, problem: string) {
        super(`${problem} at character ${position + 1} of \`when\`: ${source}`);
        this.name = "WhenSyntaxError";
    }
}

type Token =
    | { kind: "key"; value: string; at: number }
    | { kind: "literal"; value: WhenValue; at: number }
    | { kind: "op"; value: "!" | "&&" | "||" | "==" | "!=" | "(" | ")"; at: number }
    | { kind: "end"; at: number };

function tokenize(source: string): Token[] {
    const tokens: Token[] = [];
    let at = 0;
    while (at < source.length) {
        const char = source[at];
        if (char === " " || char === "\t" || char === "\n" || char === "\r") {
            at += 1;
            continue;
        }
        const two = source.slice(at, at + 2);
        if (two === "&&" || two === "||" || two === "==" || two === "!=") {
            // `===` and `!==` are what someone who writes JavaScript reaches for; say so here
            // rather than report the stray `=` that follows.
            if (source[at + 2] === "=") {
                throw new WhenSyntaxError(source, at, `\`${two}=\` is written \`${two}\``);
            }
            tokens.push({ kind: "op", value: two, at });
            at += 2;
            continue;
        }
        if (char === "!" || char === "(" || char === ")") {
            tokens.push({ kind: "op", value: char, at });
            at += 1;
            continue;
        }
        if (char === "'" || char === "\"") {
            const close = source.indexOf(char, at + 1);
            if (close < 0) {
                throw new WhenSyntaxError(source, at, "Text that is never closed");
            }
            tokens.push({ kind: "literal", value: source.slice(at + 1, close), at });
            at = close + 1;
            continue;
        }
        const number = /^-?\d+(\.\d+)?(?![A-Za-z0-9_.])/.exec(source.slice(at));
        if (number) {
            tokens.push({ kind: "literal", value: Number(number[0]), at });
            at += number[0].length;
            continue;
        }
        const word = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(source.slice(at));
        if (word) {
            const text = word[0];
            if (text === "true" || text === "false") {
                tokens.push({ kind: "literal", value: text === "true", at });
            } else if (!KEY_PATTERN.test(text)) {
                throw new WhenSyntaxError(source, at, "A key longer than 64 characters");
            } else {
                tokens.push({ kind: "key", value: text, at });
            }
            at += text.length;
            continue;
        }
        throw new WhenSyntaxError(source, at, char === "=" ? "`=` is written `==`" : `\`${char}\` means nothing here`);
    }
    tokens.push({ kind: "end", at: source.length });
    return tokens;
}

function truthy(value: WhenValue | undefined): boolean {
    return value !== undefined && value !== false && value !== "" && value !== 0;
}

/**
 * Read an expression. Throws {@link WhenSyntaxError}, naming the character, when it is not one.
 */
export function parseWhen(source: string): WhenExpression {
    if (typeof source !== "string") {
        throw new TypeError("`when` is an expression, written as text.");
    }
    if (source.length > WHEN_MAX_LENGTH) {
        throw new WhenSyntaxError(source.slice(0, 40) + "...", WHEN_MAX_LENGTH, `An expression longer than ${WHEN_MAX_LENGTH} characters`);
    }
    const tokens = tokenize(source);
    let index = 0;
    const peek = (): Token => tokens[index];
    const isOp = (value: string): boolean => {
        const token = peek();
        return token.kind === "op" && token.value === value;
    };

    type Operand = (read: WhenRead) => WhenValue | undefined;

    const operand = (): Operand => {
        const token = peek();
        if (token.kind === "key") {
            index += 1;
            const key = token.value;
            return read => read(key);
        }
        if (token.kind === "literal") {
            index += 1;
            const value = token.value;
            return () => value;
        }
        throw new WhenSyntaxError(source, token.at, token.kind === "end" ? "The expression stops short" : `\`${token.value}\` where a key or a value belongs`);
    };

    const comparison = (): WhenExpression => {
        const left = operand();
        if (isOp("==") || isOp("!=")) {
            const equal = isOp("==");
            index += 1;
            const right = operand();
            return read => (left(read) === right(read)) === equal;
        }
        return read => truthy(left(read));
    };

    const unary = (depth: number): WhenExpression => {
        if (depth > WHEN_MAX_DEPTH) {
            throw new WhenSyntaxError(source, peek().at, "An expression nested too deep");
        }
        if (isOp("!")) {
            index += 1;
            const inner = unary(depth + 1);
            return read => !inner(read);
        }
        if (isOp("(")) {
            const open = peek().at;
            index += 1;
            const inner = or(depth + 1);
            if (!isOp(")")) {
                throw new WhenSyntaxError(source, open, "A `(` that is never closed");
            }
            index += 1;
            return inner;
        }
        return comparison();
    };

    const and = (depth: number): WhenExpression => {
        const terms = [unary(depth)];
        while (isOp("&&")) {
            index += 1;
            terms.push(unary(depth));
        }
        return terms.length === 1 ? terms[0] : read => terms.every(term => term(read));
    };

    function or(depth: number): WhenExpression {
        const terms = [and(depth)];
        while (isOp("||")) {
            index += 1;
            terms.push(and(depth));
        }
        return terms.length === 1 ? terms[0] : read => terms.some(term => term(read));
    }

    const expression = or(0);
    const rest = peek();
    if (rest.kind !== "end") {
        throw new WhenSyntaxError(source, rest.at, `\`${rest.kind === "op" ? rest.value : String(rest.value)}\` where the expression should have ended`);
    }
    return expression;
}

/** Throws unless `key` is one a plugin may set. */
export function assertWhenKey(key: unknown): asserts key is string {
    if (typeof key !== "string" || !KEY_PATTERN.test(key) || key === "true" || key === "false") {
        throw new TypeError("A context key is letters, digits, `_` and `.`, starts with a letter, and is at most 64 characters.");
    }
    const reserved = WHEN_RESERVED_PREFIXES.find(prefix => key.startsWith(prefix));
    if (reserved) {
        throw new TypeError(`Context keys that start with \`${reserved}\` are Studio's own; \`${key}\` cannot be set.`);
    }
}

/** Throws unless `value` is one a key may hold. `null` and `undefined` clear the key. */
export function assertWhenValue(value: unknown): asserts value is WhenValue | null | undefined {
    if (value === null || value === undefined || typeof value === "boolean") {
        return;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
        return;
    }
    if (typeof value === "string" && value.length <= WHEN_MAX_TEXT) {
        return;
    }
    throw new TypeError(`A context key holds text of at most ${WHEN_MAX_TEXT} characters, a number, true or false.`);
}

export type WhenKeys = {
    /** Set a key, or clear it with `null`. Answers whether anything changed. */
    set(key: unknown, value: unknown): boolean;
    read: WhenRead;
};

/** The keys one plugin has set. */
export function createWhenKeys(): WhenKeys {
    const values = new Map<string, WhenValue>();
    return {
        set(key, value) {
            assertWhenKey(key);
            assertWhenValue(value);
            if (value === null || value === undefined) {
                return values.delete(key);
            }
            if (values.get(key) === value) {
                return false;
            }
            if (!values.has(key) && values.size >= WHEN_MAX_KEYS) {
                throw new RangeError(`A plugin holds at most ${WHEN_MAX_KEYS} context keys; clear one with null before setting \`${key}\`.`);
            }
            values.set(key, value);
            return true;
        },
        read: key => values.get(key),
    };
}
