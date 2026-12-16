import type { ReactNode } from "react";

/**
 * A small Markdown renderer for messages in the conversation.
 *
 * It covers what a reply in this panel actually contains: headings, paragraphs, lists, quotes, fenced
 * code, pipe tables, inline code, emphasis, and links. Everything else is shown as the text it was written as.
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

type TableAlignment = "left" | "center" | "right";

type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

type Block =
    | { kind: "heading"; level: HeadingLevel; text: string }
    | { kind: "paragraph"; text: string }
    | { kind: "code"; language: string; code: string }
    | { kind: "list"; items: string[] }
    | { kind: "quote"; text: string }
    | { kind: "table"; headers: string[]; alignments: TableAlignment[]; rows: string[][] };

const TABLE_ALIGNMENT_CLASS: Record<TableAlignment, string> = {
    left: "text-left",
    center: "text-center",
    right: "text-right",
};

const HEADING_TAGS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;

const HEADING_CLASSES: Record<HeadingLevel, string> = {
    1: "text-sm font-semibold leading-5 text-fg",
    2: "text-xs font-semibold leading-5 text-fg",
    3: "text-xs font-medium leading-5 text-fg",
    4: "text-2xs font-semibold leading-4 text-fg",
    5: "text-2xs font-medium leading-4 text-fg",
    6: "text-2xs font-medium leading-4 text-fg-muted",
};

/** Split one pipe-table row, keeping pipes inside inline code and escaped pipes in their cell. */
function splitTableRow(line: string): string[] {
    let source = line.trim();
    if (source.startsWith("|")) {
        source = source.slice(1);
    }
    if (source.endsWith("|") && !source.endsWith("\\|")) {
        source = source.slice(0, -1);
    }
    const cells: string[] = [];
    let cell = "";
    let inCode = false;
    for (let index = 0; index < source.length; index += 1) {
        const char = source[index];
        if (char === "\\" && source[index + 1] === "|" && !inCode) {
            cell += "|";
            index += 1;
            continue;
        }
        if (char === "`") {
            inCode = !inCode;
            cell += char;
            continue;
        }
        if (char === "|" && !inCode) {
            cells.push(cell.trim());
            cell = "";
            continue;
        }
        cell += char;
    }
    cells.push(cell.trim());
    return cells;
}

function parseTableAlignments(line: string): TableAlignment[] | null {
    const cells = splitTableRow(line);
    if (cells.length === 0) {
        return null;
    }
    const alignments: TableAlignment[] = [];
    for (const cell of cells) {
        const marker = cell.trim();
        if (!/^:?-{3,}:?$/.test(marker)) {
            return null;
        }
        const left = marker.startsWith(":");
        const right = marker.endsWith(":");
        alignments.push(left && right ? "center" : right ? "right" : "left");
    }
    return alignments;
}

function tableAt(lines: readonly string[], start: number): { block: Extract<Block, { kind: "table" }>; next: number } | null {
    if (start + 1 >= lines.length || !lines[start].includes("|")) {
        return null;
    }
    const alignments = parseTableAlignments(lines[start + 1]);
    if (!alignments) {
        return null;
    }
    const headers = splitTableRow(lines[start]);
    if (headers.length !== alignments.length) {
        return null;
    }
    const rows: string[][] = [];
    let index = start + 2;
    while (index < lines.length) {
        const line = lines[index];
        if (line.trim() === "" || !line.includes("|") || line.trimStart().startsWith("```") || /^\s*>/.test(line)) {
            break;
        }
        const cells = splitTableRow(line);
        rows.push(alignments.map((_, column) => cells[column] ?? ""));
        index += 1;
    }
    return { block: { kind: "table", headers, alignments, rows }, next: index };
}

/** Split a reply into blocks: fenced code first, then headings, tables, paragraphs, lists and quotes. */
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
        const heading = /^(#{1,6})(?:[ \t]+(.*))?[ \t]*$/.exec(line.trimStart());
        if (heading) {
            endParagraph();
            endList();
            endQuote();
            blocks.push({
                kind: "heading",
                level: heading[1].length as HeadingLevel,
                text: (heading[2] ?? "").replace(/[ \t]+#+[ \t]*$/, "").trimEnd(),
            });
            continue;
        }
        const table = tableAt(lines, index);
        if (table) {
            endParagraph();
            endList();
            endQuote();
            blocks.push(table.block);
            index = table.next - 1;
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

/** One message, as the panel draws it. */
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
                if (block.kind === "heading") {
                    const Tag = HEADING_TAGS[block.level - 1];
                    return (
                        <Tag key={key} className={HEADING_CLASSES[block.level]}>
                            {toInline(block.text, key)}
                        </Tag>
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
                if (block.kind === "table") {
                    return (
                        <div key={key} className="min-w-0 overflow-x-auto rounded-md border border-edge">
                            <table className="w-full border-collapse text-2xs leading-4">
                                <thead className="bg-fill-subtle">
                                    <tr>
                                        {block.headers.map((cell, cellIndex) => (
                                            <th
                                                key={`${key}-h-${cellIndex}`}
                                                className={"border-b border-edge px-2 py-1.5 align-top font-medium text-fg " + TABLE_ALIGNMENT_CLASS[block.alignments[cellIndex] ?? "left"]}
                                            >
                                                {toInline(cell, `${key}-h-${cellIndex}`)}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                {block.rows.length > 0 ? (
                                    <tbody>
                                        {block.rows.map((row, rowIndex) => (
                                            <tr key={`${key}-r-${rowIndex}`}>
                                                {row.map((cell, cellIndex) => (
                                                    <td
                                                        key={`${key}-r-${rowIndex}-c-${cellIndex}`}
                                                        className={"break-words px-2 py-1.5 align-top text-fg-muted " + (rowIndex > 0 ? "border-t border-edge " : "") + TABLE_ALIGNMENT_CLASS[block.alignments[cellIndex] ?? "left"]}
                                                    >
                                                        {toInline(cell, `${key}-r-${rowIndex}-c-${cellIndex}`)}
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
                                    </tbody>
                                ) : null}
                            </table>
                        </div>
                    );
                }
                return (
                    <p key={key} className="whitespace-pre-wrap break-words">{toInline(block.text, key)}</p>
                );
            })}
        </div>
    );
}
