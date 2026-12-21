/**
 * Reading the text out of a Word document (.docx) and a spreadsheet (.xlsx).
 *
 * Both are a zip of XML parts. Unzipping happens in main (it has zlib); everything here is pure and
 * takes the parts as strings, so it is unit tested without an archive. Only text is read: no
 * formatting beyond "is this paragraph a heading", no formulas, no images.
 *
 * The XML is machine-written and regular, so it is read by a forward scan for the few elements an
 * import needs rather than by a DOM parser - which is also what lets this module run in main and
 * under vitest's node environment alike.
 *
 * The file is whatever the author was sent, and it is read in the main process, so two things hold
 * whatever the parts contain:
 *
 * - The scan is linear. It used to be a set of lazy patterns (`<w:p\b[^>]*>[\s\S]*?<\/w:p>`), and a
 *   pattern like that starts over from every opening tag whose close is missing: half a megabyte of
 *   unclosed tags held main for ten seconds. Here every search moves forward and a missing close is
 *   remembered (see `scanElements`).
 * - What is read is bounded. A worksheet says where each cell sits, so a few hundred bytes can ask
 *   for millions of cells, and one shared string can be referenced from every cell; `ReadBudget`
 *   counts what a read materialises and `OfficeTooLargeError` ends it.
 */

/** The parts a docx read needs. Missing optional parts are fine. */
export const DOCX_PARTS = ["word/document.xml", "word/styles.xml"] as const;

/** Whether an archive entry is a part an xlsx read needs. */
export function isXlsxPart(name: string): boolean {
    return name === "xl/workbook.xml"
        || name === "xl/_rels/workbook.xml.rels"
        || name === "xl/sharedStrings.xml"
        || /^xl\/worksheets\/[^/]+\.xml$/.test(name);
}

export type DocxParagraph = {
    text: string;
    /** 1-based heading level when the paragraph is a heading (or the document title, level 0). */
    headingLevel?: number;
};

export type XlsxSheet = {
    name: string;
    /** Dense rows of cell text; trailing empty cells trimmed, empty rows kept as `[]`. */
    rows: string[][];
};

/** The document would read into more than an import holds. Main reports it as `tooLarge`. */
export class OfficeTooLargeError extends Error {
    constructor() {
        super("The document is too large to import");
        this.name = "OfficeTooLargeError";
    }
}

/**
 * The most paragraphs, table rows, worksheet rows and cells one read returns, padding included.
 * A long visual novel is tens of thousands of lines; two million is far past any script and still
 * a result main can hold and hand to the renderer.
 */
export const OFFICE_MAX_ITEMS = 2_000_000;
/** The most text one read returns, in UTF-16 units. */
export const OFFICE_MAX_TEXT = 32 * 1024 * 1024;

type ReadBudget = { items: number; text: number };

function newBudget(): ReadBudget {
    return { items: OFFICE_MAX_ITEMS, text: OFFICE_MAX_TEXT };
}

/** Charged before the allocation it accounts for, so an oversized read ends without making it. */
function spend(budget: ReadBudget, items: number, text: number): void {
    budget.items -= items;
    budget.text -= text;
    if (budget.items < 0 || budget.text < 0) {
        throw new OfficeTooLargeError();
    }
}

export function decodeXmlEntities(value: string): string {
    return value.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_match, entity: string) => {
        switch (entity) {
            case "amp": return "&";
            case "lt": return "<";
            case "gt": return ">";
            case "quot": return "\"";
            case "apos": return "'";
            default: {
                const code = entity.startsWith("#x") ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
                return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
            }
        }
    });
}

function attribute(tag: string, name: string): string | undefined {
    const match = new RegExp(`\\s${name.replace(":", "\\:")}="([^"]*)"`).exec(tag);
    return match ? decodeXmlEntities(match[1]) : undefined;
}

// ---------------------------------------------------------------------------
// scanning
// ---------------------------------------------------------------------------

type XmlElement = {
    name: string;
    /** The opening tag, from `<` to `>`. */
    tag: string;
    /** What the element holds; `undefined` for a self-closing tag. */
    inner: string | undefined;
};

/** Whether the tag name that started before `index` ends there: `<w:p` must not match `<w:pPr`. */
function isTagNameEnd(xml: string, index: number): boolean {
    const code = xml.charCodeAt(index);
    return code === 0x3e /* > */ || code === 0x2f /* / */
        || code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

/** Where the next `<name` tag opens at or after `from`, or -1. */
function findOpening(xml: string, name: string, from: number): number {
    const needle = `<${name}`;
    let index = xml.indexOf(needle, from);
    while (index >= 0 && !isTagNameEnd(xml, index + needle.length)) {
        index = xml.indexOf(needle, index + 1);
    }
    return index;
}

/**
 * Every `<name ...>...</name>` and `<name .../>` among `names`, in document order. An element ends
 * at the first close of its name (these parts never nest the elements read here inside themselves),
 * and nothing inside a returned element is returned again.
 *
 * Linear in `xml` whatever it holds: the cursor only moves forward, the position of the next `>` is
 * kept between openings that share it, and once a name's close is found missing no later opening
 * of that name looks for one - only its self-closing form can still match.
 */
function* scanElements(xml: string, names: readonly string[]): Generator<XmlElement> {
    const openings = names.map(name => ({ name, at: findOpening(xml, name, 0), closes: true }));
    let cursor = 0;
    let tagEnd = -1;
    for (;;) {
        let first: (typeof openings)[number] | undefined;
        for (const opening of openings) {
            if (opening.at >= 0 && opening.at < cursor) {
                opening.at = findOpening(xml, opening.name, cursor);
            }
            if (opening.at >= 0 && (!first || opening.at < first.at)) {
                first = opening;
            }
        }
        if (!first) {
            return;
        }
        const start = first.at;
        if (tagEnd < start) {
            tagEnd = xml.indexOf(">", start);
            if (tagEnd < 0) {
                return;
            }
        }
        if (xml.charCodeAt(tagEnd - 1) === 0x2f) {
            yield { name: first.name, tag: xml.slice(start, tagEnd + 1), inner: undefined };
            cursor = tagEnd + 1;
            continue;
        }
        if (first.closes) {
            const closing = `</${first.name}>`;
            const end = xml.indexOf(closing, tagEnd + 1);
            if (end >= 0) {
                yield { name: first.name, tag: xml.slice(start, tagEnd + 1), inner: xml.slice(tagEnd + 1, end) };
                cursor = end + closing.length;
                continue;
            }
            first.closes = false;
        }
        // An opening with no close is not an element: look past it.
        cursor = start + 1;
    }
}

function firstElement(xml: string, name: string): XmlElement | undefined {
    for (const element of scanElements(xml, [name])) {
        return element;
    }
    return undefined;
}

/** Every opening (or self-closing) `<name ...>` tag, whether or not the element is closed. */
function* openingTags(xml: string, name: string, from = 0): Generator<string> {
    let cursor = from;
    for (;;) {
        const start = findOpening(xml, name, cursor);
        if (start < 0) {
            return;
        }
        const end = xml.indexOf(">", start);
        if (end < 0) {
            return;
        }
        yield xml.slice(start, end + 1);
        cursor = end + 1;
    }
}

function firstTag(xml: string, name: string, from = 0): string | undefined {
    for (const tag of openingTags(xml, name, from)) {
        return tag;
    }
    return undefined;
}

// ---------------------------------------------------------------------------
// docx
// ---------------------------------------------------------------------------

/** The level an `<w:outlineLvl w:val="n"/>` at or after `from` declares, when it is one digit. */
function outlineLevel(xml: string, from = 0): number | undefined {
    const tag = firstTag(xml, "w:outlineLvl", from);
    const value = tag ? attribute(tag, "w:val") : undefined;
    return value !== undefined && /^\d$/.test(value) ? Number(value) : undefined;
}

/**
 * Which style ids are headings, read from styles.xml.
 *
 * The id alone is not enough: Word localises it, so a Chinese document's "Heading 1" is saved under
 * the id `1`. The style's `w:name` (always the English built-in name) and its outline level are what
 * say it is a heading.
 */
function readHeadingStyles(stylesXml: string | undefined): Map<string, number> {
    const levels = new Map<string, number>();
    if (!stylesXml) {
        return levels;
    }
    for (const style of scanElements(stylesXml, ["w:style"])) {
        const styleId = attribute(style.tag, "w:styleId");
        if (!styleId || style.inner === undefined) {
            continue;
        }
        const nameTag = firstTag(style.inner, "w:name");
        const name = nameTag ? attribute(nameTag, "w:val")?.toLowerCase() ?? "" : "";
        const heading = /^heading\s*(\d)$/.exec(name);
        if (heading) {
            levels.set(styleId, Number(heading[1]));
            continue;
        }
        if (name === "title") {
            levels.set(styleId, 0);
            continue;
        }
        const outline = outlineLevel(style.inner);
        if (outline !== undefined) {
            levels.set(styleId, outline + 1);
        }
    }
    return levels;
}

function headingLevelFromStyleId(styleId: string): number | undefined {
    const heading = /^heading\s*(\d)$/i.exec(styleId);
    if (heading) {
        return Number(heading[1]);
    }
    return /^title$/i.test(styleId) ? 0 : undefined;
}

const PARAGRAPH_TEXT_ELEMENTS = ["w:t", "w:tab", "w:br", "w:cr", "w:noBreakHyphen"] as const;

/** The visible text of one `<w:p>`'s inner XML. Deleted revisions are `w:delText`, so never read. */
function paragraphText(inner: string): string {
    let text = "";
    for (const element of scanElements(inner, PARAGRAPH_TEXT_ELEMENTS)) {
        if (element.name === "w:t") {
            text += decodeXmlEntities(element.inner ?? "");
        } else if (element.inner !== undefined) {
            // The marks are empty elements; anything else under these names is not one.
            continue;
        } else if (element.name === "w:tab") {
            text += "\t";
        } else if (element.name === "w:noBreakHyphen") {
            text += "-";
        } else {
            text += "\n";
        }
    }
    return text;
}

/** One paragraph, from the XML between its `<w:p ...>` and `</w:p>`. */
function readParagraph(inner: string, headingStyles: Map<string, number>): DocxParagraph {
    const text = paragraphText(inner);
    const styleTag = firstTag(inner, "w:pStyle");
    const styleId = styleTag ? attribute(styleTag, "w:val") : undefined;
    let headingLevel = styleId !== undefined ? headingStyles.get(styleId) ?? headingLevelFromStyleId(styleId) : undefined;
    if (headingLevel === undefined) {
        const properties = inner.indexOf("<w:pPr>");
        const outline = properties < 0 ? undefined : outlineLevel(inner, properties);
        if (outline !== undefined && outline < 9) {
            headingLevel = outline + 1;
        }
    }
    return headingLevel === undefined ? { text } : { text, headingLevel };
}

/** What `<w:body>` holds, or the whole part when it has none. */
function documentBody(documentXml: string): string {
    const start = findOpening(documentXml, "w:body", 0);
    const open = start < 0 ? -1 : documentXml.indexOf(">", start);
    const close = documentXml.lastIndexOf("</w:body>");
    return open >= 0 && close > open ? documentXml.slice(open + 1, close) : documentXml;
}

/**
 * Every paragraph of the document body, in order.
 *
 * A table row reads as one paragraph whose cells are joined by a tab: a two-column "speaker | line"
 * table is a common way to lay out a script in Word, and a tab is the separator the paste wizard
 * already recognises as "a spreadsheet column pair".
 */
export function readDocxParagraphs(parts: Partial<Record<string, string>>): DocxParagraph[] {
    const documentXml = parts["word/document.xml"];
    if (!documentXml) {
        throw new Error("The document has no word/document.xml");
    }
    const headingStyles = readHeadingStyles(parts["word/styles.xml"]);
    const budget = newBudget();
    const out: DocxParagraph[] = [];
    const push = (paragraph: DocxParagraph) => {
        spend(budget, 1, paragraph.text.length);
        out.push(paragraph);
    };
    // Tables first-class, paragraphs otherwise; a self-closing `<w:p/>` is an empty paragraph.
    for (const element of scanElements(documentBody(documentXml), ["w:tbl", "w:p"])) {
        if (element.name === "w:p") {
            push(element.inner === undefined ? { text: "" } : readParagraph(element.inner, headingStyles));
            continue;
        }
        for (const row of scanElements(element.inner ?? "", ["w:tr"])) {
            const cells: string[] = [];
            for (const cell of scanElements(row.inner ?? "", ["w:tc"])) {
                const paragraphs: string[] = [];
                for (const paragraph of scanElements(cell.inner ?? "", ["w:p"])) {
                    if (paragraph.inner !== undefined) {
                        paragraphs.push(readParagraph(paragraph.inner, headingStyles).text);
                    }
                }
                cells.push(paragraphs.join(" ").trim());
            }
            push({ text: cells.join("\t").replace(/\t+$/, "") });
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// xlsx
// ---------------------------------------------------------------------------

/** Text of an `<si>` or `<is>`: every `<t>`, minus the phonetic guide runs Japanese Excel adds. */
function richText(xml: string): string {
    let text = "";
    // A phonetic run is scanned as an element so the `<t>` inside it is passed over with it.
    for (const element of scanElements(xml, ["rPh", "t"])) {
        if (element.name === "t") {
            text += decodeXmlEntities(element.inner ?? "");
        }
    }
    return text;
}

const XLSX_MAX_ROWS = 1_048_576;
const XLSX_MAX_COLUMNS = 16_384;

function checkedRowIndex(value: string): number {
    const row = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(row) || row < 1 || row > XLSX_MAX_ROWS) {
        throw new Error("Invalid worksheet row");
    }
    return row - 1;
}

function columnIndex(reference: string): number {
    const match = /^([A-Z]+)(\d+)$/i.exec(reference);
    if (!match) {
        throw new Error("Invalid worksheet cell reference");
    }
    checkedRowIndex(match[2]);
    let index = 0;
    for (const letter of match[1].toUpperCase()) {
        index = index * 26 + (letter.charCodeAt(0) - 64);
        if (index > XLSX_MAX_COLUMNS) {
            throw new Error("Invalid worksheet column");
        }
    }
    return index - 1;
}

/**
 * The rows of one worksheet.
 *
 * A row and a cell each say where they sit, and the result is dense, so the gaps are filled. The
 * budget is charged for the filling as well as for the text: without it 500 rows that each name
 * one cell in the last column read into eight million strings. An empty cell is not placed at all -
 * a trailing one is trimmed and an inner one is filling anyway - so a sheet that merely styles its
 * blank cells out to the last column costs nothing.
 */
function readSheetRows(sheetXml: string, sharedStrings: string[], budget: ReadBudget): string[][] {
    const rows: string[][] = [];
    const data = firstElement(sheetXml, "sheetData")?.inner ?? "";
    let nextRow = 0;
    for (const rowElement of scanElements(data, ["row"])) {
        const declared = attribute(rowElement.tag, "r");
        const rowIndex = declared === undefined ? nextRow : checkedRowIndex(declared);
        if (rowIndex >= XLSX_MAX_ROWS) {
            throw new Error("Invalid worksheet row");
        }
        if (rowIndex >= rows.length) {
            spend(budget, rowIndex + 1 - rows.length, 0);
        }
        while (rows.length < rowIndex) {
            rows.push([]);
        }
        const cells: string[] = [];
        let nextColumn = 0;
        for (const cell of scanElements(rowElement.inner ?? "", ["c"])) {
            const reference = attribute(cell.tag, "r");
            const column = reference === undefined ? nextColumn : columnIndex(reference);
            if (column >= XLSX_MAX_COLUMNS) {
                throw new Error("Invalid worksheet column");
            }
            nextColumn = column + 1;
            const type = attribute(cell.tag, "t");
            const inner = cell.inner ?? "";
            const raw = firstElement(inner, "v")?.inner;
            let value = "";
            if (type === "s") {
                value = sharedStrings[Number(raw)] ?? "";
            } else if (type === "inlineStr") {
                value = richText(firstElement(inner, "is")?.inner ?? "");
            } else if (type === "b") {
                value = raw === "1" ? "TRUE" : "FALSE";
            } else if (raw !== undefined) {
                value = decodeXmlEntities(raw);
            }
            if (value === "") {
                continue;
            }
            spend(budget, Math.max(0, column + 1 - cells.length), value.length);
            while (cells.length < column) {
                cells.push("");
            }
            cells[column] = value;
        }
        rows[rowIndex] = cells;
        nextRow = rowIndex + 1;
    }
    return rows;
}

/** Every worksheet, in workbook order, as rows of text. */
export function readXlsxSheets(parts: Partial<Record<string, string>>): XlsxSheet[] {
    const workbook = parts["xl/workbook.xml"];
    if (!workbook) {
        throw new Error("The workbook has no xl/workbook.xml");
    }
    // The table is not returned, but it is built whole, so it is bounded on its own.
    const tableBudget = newBudget();
    const sharedStrings: string[] = [];
    for (const item of scanElements(parts["xl/sharedStrings.xml"] ?? "", ["si"])) {
        const text = richText(item.inner ?? "");
        spend(tableBudget, 1, text.length);
        sharedStrings.push(text);
    }
    const targets = new Map<string, string>();
    for (const tag of openingTags(parts["xl/_rels/workbook.xml.rels"] ?? "", "Relationship")) {
        const id = attribute(tag, "Id");
        const target = attribute(tag, "Target");
        if (id && target) {
            const normalized = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
            targets.set(id, normalized.replace(/\/\.\//g, "/"));
        }
    }
    // One budget for the workbook: the sheets are returned together.
    const budget = newBudget();
    const sheets: XlsxSheet[] = [];
    let ordinal = 0;
    for (const tag of openingTags(workbook, "sheet")) {
        ordinal += 1;
        const name = attribute(tag, "name") ?? `Sheet${ordinal}`;
        const relId = attribute(tag, "r:id");
        const path = (relId && targets.get(relId)) ?? `xl/worksheets/sheet${ordinal}.xml`;
        const xml = parts[path];
        if (xml === undefined) {
            continue;
        }
        spend(budget, 1, name.length);
        sheets.push({ name, rows: readSheetRows(xml, sharedStrings, budget) });
    }
    return sheets;
}

export type OfficeReadResult =
    | { ok: true; kind: "docx"; paragraphs: DocxParagraph[] }
    | { ok: true; kind: "xlsx"; sheets: XlsxSheet[] }
    | { ok: false; reason: "unreadable" | "notOffice" | "tooLarge" };
