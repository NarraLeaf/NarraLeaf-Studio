/**
 * Shared scanning primitives for the style ratchet and codemod.
 *
 * Both tools inspect string and template literals in shipped renderer sources. TypeScript's parser
 * distinguishes those literals from comments, JSX text, regular expressions and identifiers while
 * preserving source offsets for the codemod.
 *
 * Two kinds of check live here. METRICS are plain patterns counted across every literal. The
 * ELEMENT_METRICS need to know where a literal ends up - on which element, or whether it is a class
 * list at all - so they walk the syntax tree instead.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/** Patterns the design-system consolidation is retiring. See docs/design-system.md. */
export const METRICS = {
    "arbitrary-hex": /\[#[0-9a-fA-F]{3,8}\]/g,
    "raw-neutral-palette": /\b(?:bg|text|border|ring|divide|from|via|to)-(?:gray|slate|zinc|neutral|stone)-\d/g,
    "raw-white-black-alpha": /\b(?:bg|text|border|ring|divide|shadow|from|via|to)-(?:white|black)\/\d/g,
    "arbitrary-px-font": /text-\[\d+px\]/g,
    "bare-or-arbitrary-rounded": /\brounded(?![-\w])|rounded-\[/g,
    "raw-accent": /#40a8c4|\b(?:bg|text|border|ring)-cyan-\d/gi,
    // A height pinned off the control scale (docs/design-system.md §3). Controls take a `size`; a
    // row or strip that really needs its own height says so with `min-h-0` and a scale class.
    "arbitrary-min-height": /\bmin-h-\[\d+px\]/g,
    // `edge` is for borders only (§1); a hover background is `hover:bg-fill` or `hover:bg-fill-subtle`
    // (§5), which is what the shared ghost button uses.
    "edge-as-hover-fill": /\bhover:bg-edge(?:-[a-z]+)?(?:\/\d+)?(?![\w-])/g,
};

/**
 * Metrics that may never rise, not even with `--save`: each match is a defect rather than debt with a
 * legitimate floor, so there is no rise to argue for.
 */
export const HARD_METRICS = new Set(["uppercase-label", "native-control-ring"]);

/** The elements `styles.css` strips of `box-shadow` with `!important` on `:focus`. */
const NATIVE_CONTROLS = new Set(["button", "input", "select", "textarea"]);
/** `focus:ring-*` and `focus-visible:ring-*`, except the harmless `ring-0`. */
const FOCUS_RING = /\bfocus(?:-visible)?:ring(?!-0(?![\w.]))(?:-[\w./[\]%-]+)?/g;
const UPPERCASE = /(?<![\w:-])uppercase(?![\w-])/g;
const CLASS_CALLS = new Set(["cn", "clsx", "classNames", "twMerge", "cva"]);
const CLASS_NAME = /class(?:Name)?$/i;

const isLiteral = node => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ||
    node.kind === ts.SyntaxKind.TemplateHead || node.kind === ts.SyntaxKind.TemplateMiddle ||
    node.kind === ts.SyntaxKind.TemplateTail;

/**
 * Whether a literal is a list of classes. `"uppercase"` is also a word a string-node keyword list
 * holds, so a single bare token only counts where the code says it is a class: a `className`
 * attribute, a `cn()` argument, or a binding named like one.
 */
function isClassList(node, text) {
    if (text.trim().split(/\s+/).length > 1) return true;
    for (let parent = node.parent; parent; parent = parent.parent) {
        if (ts.isJsxAttribute(parent)) return CLASS_NAME.test(parent.name.getText());
        if (ts.isCallExpression(parent) && ts.isIdentifier(parent.expression) &&
            CLASS_CALLS.has(parent.expression.text)) return true;
        if ((ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) &&
            parent.name && CLASS_NAME.test(parent.name.getText())) return true;
        if (ts.isBlock(parent) || ts.isSourceFile(parent)) return false;
    }
    return false;
}

/** Text of a literal without its quotes or template delimiters, and where that text starts. */
function literalBody(node, source) {
    const start = node.getStart(source);
    return { start, text: source.text.slice(start, node.end) };
}

/**
 * The element-aware metrics, as source offsets per metric:
 *
 * - `uppercase-label`: the `uppercase` utility in a class list. Labels are written in the case they
 *   are read in; an eyebrow is `FieldLabel`, which does not shout.
 * - `native-control-ring`: a `focus:ring-*` on a `<button>`, `<input>`, `<select>` or `<textarea>`.
 *   `styles.css` removes those elements' `box-shadow` on focus with `!important`, and a ring is a
 *   box-shadow, so the class draws nothing (§5). Classes reach the element literally, through
 *   `cn()`, or through a constant declared in the same file; all three are followed.
 */
export function elementMetrics(src, file = "source.tsx") {
    const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const source = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, kind);
    const found = { "uppercase-label": new Set(), "native-control-ring": new Set() };
    const constants = new Map();

    (function collect(node) {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
            constants.set(node.name.text, node.initializer);
        }
        if (isLiteral(node)) {
            const { start, text } = literalBody(node, source);
            const matches = [...text.matchAll(UPPERCASE)];
            if (matches.length > 0 && isClassList(node, text)) {
                for (const match of matches) found["uppercase-label"].add(start + match.index);
            }
        }
        ts.forEachChild(node, collect);
    })(source);

    const ringsIn = (node, seen) => {
        if (isLiteral(node)) {
            const { start, text } = literalBody(node, source);
            for (const match of text.matchAll(FOCUS_RING)) found["native-control-ring"].add(start + match.index);
        } else if (ts.isIdentifier(node) && constants.has(node.text) && !seen.has(node.text)) {
            seen.add(node.text);
            ringsIn(constants.get(node.text), seen);
        }
        ts.forEachChild(node, child => ringsIn(child, seen));
    };
    (function elements(node) {
        if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
            ts.isIdentifier(node.tagName) && NATIVE_CONTROLS.has(node.tagName.text)) {
            for (const attribute of node.attributes.properties) {
                if (ts.isJsxAttribute(attribute) && attribute.name.getText(source) === "className" &&
                    attribute.initializer) ringsIn(attribute.initializer, new Set());
            }
        }
        ts.forEachChild(node, elements);
    })(source);

    return Object.fromEntries(Object.entries(found).map(([key, offsets]) => [key, [...offsets].sort((a, b) => a - b)]));
}

/** Every metric's matches in one file, as source offsets. */
export function scanFile(file) {
    const { src, styles } = readCode(file);
    const result = {};
    for (const [key, re] of Object.entries(METRICS)) {
        result[key] = [...styles.matchAll(re)].map(match => match.index);
    }
    return { src, offsets: { ...result, ...elementMetrics(src, file) } };
}

/** Every metric name, in report order. */
export const ALL_METRICS = [...Object.keys(METRICS), ...HARD_METRICS];

/** Collect shipped renderer sources; test fixtures and generated build output are not UI code. */
export function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        if (name === "dist" || name === "node_modules" || name === "__tests__") continue;
        const full = join(dir, name);
        const st = statSync(full);
        if (st.isDirectory()) walk(full, out);
        else if (/\.tsx?$/.test(name) && !/\.(?:test|spec)\.tsx?$/.test(name)) out.push(full);
    }
    return out;
}

/** Retain literal source text, blanking all other characters without changing offsets. */
export function styleLiterals(src, file = "source.tsx") {
    const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const source = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, kind);
    const out = src.split("").map(character => character === "\n" ? "\n" : " ");
    function visit(node) {
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ||
            node.kind === ts.SyntaxKind.TemplateHead || node.kind === ts.SyntaxKind.TemplateMiddle ||
            node.kind === ts.SyntaxKind.TemplateTail) {
            for (let index = node.getStart(source); index < node.end; index += 1) out[index] = src[index];
        }
        ts.forEachChild(node, visit);
    }
    visit(source);
    return out.join("");
}

/** Read a file and return its original source and offset-aligned literal mask. */
export function readCode(file) {
    const src = readFileSync(file, "utf8");
    return { src, styles: styleLiterals(src, file) };
}
