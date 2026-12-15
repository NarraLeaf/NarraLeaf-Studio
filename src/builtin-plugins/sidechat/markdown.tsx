import type { ReactNode } from "react";

/**
 * A small Markdown renderer for what a model writes back.
 *
 * It covers what a reply in this panel actually contains: paragraphs, lists, quotes, fenced code,
 * inline code, emphasis, and links. Everything else is shown as the text it was written as.
 *
 * Two things it deliberately does not do:
 *
 * - **No HTML.** The model's output is untrusted text, so it is turned into React elements and
 *   never into markup; there is no sanitiser to get wrong because there is no markup to sanitise.
 * - **No clickable links.** A model can write any address, so `[text](url)` is shown as its text
 *   and its address rather than as something one click follows.
 *
 * Comments in English per project convention.
 */

type Block =
    | { kind: "paragraph"; text: string }
    | { kind: "code"; language: string; code: string }
    | { kind: "list"; items: string[] }
    | { kind: "quote"; text: string };

/** Split a reply into blocks: fenced code first, then blank-line-separated paragraphs, lists and quotes. */
function toBlocks(source: string): Block[] {
    const blocks: Block[] = [];
    const lines = source.replace(/\r\n?/g, "\n").split("\n");
    let paragraph: string[] = [];
    let list: string[] = [];
    let quote: string[] = [];
    const endParagraph = () => {
        if (paragraph.length > 0) {
            blocks.push({ kind: "paragraph", text: paragraph.join("\n") });
            paragraph = [];
        }
    };
    const endList = () => {
        if (list.length > 0) {
            blocks.push({ kind: "list", items: list });
            list = [];
        }
    };
    const endQuote = () => {
        if (quote.length > 0) {
            blocks.push({ kind: "quote", text: quote.join("\n") });
            quote = [];
        }
    };
    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        if (line.trimStart().startsWith("```")) {
            endParagraph();
            endList();
            endQuote();
            const language = line.trimStart().slice(3).trim();
            const code: string[] = [];
            index += 1;
            while (index < lines.length && !lines[index].trimStart().startsWith("```")) {
                code.push(lines[index]);
                index += 1;
            }
            blocks.push({ kind: "code", language, code: code.join("\n") });
            continue;
        }
        if (line.trim() === "") {
            endParagraph();
            endList();
            endQuote();
            continue;
        }
        const quoted = /^\s*>\s?(.*)$/.exec(line);
        if (quoted) {
            endParagraph();
            endList();
            quote.push(quoted[1]);
            continue;
        }
        const item = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
        if (item) {
            endParagraph();
            endQuote();
            list.push(item[1]);
            continue;
        }
        endList();
        endQuote();
        paragraph.push(line);
    }
    endParagraph();
    endList();
    endQuote();
    return blocks;
}

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\([^)\s]+\))/g;

/** The inline pieces of one line: code, strong, emphasis, and a link written out as text. */
function toInline(source: string, keyPrefix: string): ReactNode[] {
    const nodes: ReactNode[] = [];
    let last = 0;
    let match: RegExpExecArray | null;
    let count = 0;
    INLINE.lastIndex = 0;
    while ((match = INLINE.exec(source)) !== null) {
        if (match.index > last) {
            nodes.push(source.slice(last, match.index));
        }
        const token = match[0];
        const key = keyPrefix + "-" + String(count++);
        if (token.startsWith("`")) {
            nodes.push(
                <code key={key} className="rounded-sm bg-surface-sunken px-1 font-mono text-2xs text-fg">
                    {token.slice(1, -1)}
                </code>,
            );
        } else if (token.startsWith("**")) {
            nodes.push(<strong key={key} className="font-semibold text-fg">{token.slice(2, -2)}</strong>);
        } else if (token.startsWith("*")) {
            nodes.push(<em key={key} className="italic">{token.slice(1, -1)}</em>);
        } else {
            const link = /^\[([^\]\n]+)\]\(([^)\s]+)\)$/.exec(token);
            nodes.push(
                <span key={key}>
                    {link ? link[1] : token}
                    {link ? <span className="text-fg-subtle"> ({link[2]})</span> : null}
                </span>,
            );
        }
        last = match.index + token.length;
    }
    if (last < source.length) {
        nodes.push(source.slice(last));
    }
    return nodes;
}

/** One reply, as the panel draws it. */
export function Markdown({ text }: { text: string }) {
    const blocks = toBlocks(text);
    if (blocks.length === 0) {
        return null;
    }
    return (
        <div className="flex min-w-0 flex-col gap-2 text-xs leading-5 text-fg">
            {blocks.map((block, index) => {
                const key = "block-" + String(index);
                if (block.kind === "code") {
                    return (
                        <div key={key} className="min-w-0">
                            {block.language ? <div className="text-2xs leading-4 text-fg-subtle">{block.language}</div> : null}
                            <pre className="mt-1 max-h-60 overflow-auto rounded-md bg-surface-sunken p-2 font-mono text-2xs leading-4 text-fg">
                                <code>{block.code}</code>
                            </pre>
                        </div>
                    );
                }
                if (block.kind === "list") {
                    return (
                        <ul key={key} className="list-disc space-y-1 pl-4">
                            {block.items.map((item, itemIndex) => (
                                <li key={key + "-" + String(itemIndex)} className="break-words">{toInline(item, key + "-" + String(itemIndex))}</li>
                            ))}
                        </ul>
                    );
                }
                if (block.kind === "quote") {
                    return (
                        <blockquote key={key} className="border-l-2 border-edge-strong pl-2 text-fg-muted">
                            <p className="whitespace-pre-wrap break-words">{toInline(block.text, key)}</p>
                        </blockquote>
                    );
                }
                return (
                    <p key={key} className="whitespace-pre-wrap break-words">{toInline(block.text, key)}</p>
                );
            })}
        </div>
    );
}
