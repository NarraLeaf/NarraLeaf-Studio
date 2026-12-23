import { describe, expect, it } from "vitest";
import { OFFICE_MAX_ITEMS, OfficeTooLargeError, decodeXmlEntities, isXlsxPart, readDocxParagraphs, readXlsxSheets } from "./officeRead";

const W = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"";

function docx(body: string): string {
    return `<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`;
}

describe("readDocxParagraphs", () => {
    it("reads runs, tabs and breaks, and keeps empty paragraphs", () => {
        const parts = {
            "word/document.xml": docx(
                "<w:p><w:r><w:t>林：</w:t></w:r><w:r><w:t xml:space=\"preserve\">你好 &amp; 早安</w:t></w:r></w:p>"
                + "<w:p/>"
                + "<w:p><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t><w:br/><w:t>C</w:t></w:r></w:p>"
                + "<w:p><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:r><w:t>kept</w:t></w:r></w:p>",
            ),
        };
        expect(readDocxParagraphs(parts)).toEqual([
            { text: "林：你好 & 早安" },
            { text: "" },
            { text: "A\tB\nC" },
            { text: "kept" },
        ]);
    });

    it("finds headings through localised style ids and outline levels", () => {
        const parts = {
            "word/styles.xml": `<w:styles ${W}>`
                + "<w:style w:type=\"paragraph\" w:styleId=\"1\"><w:name w:val=\"heading 1\"/></w:style>"
                + "<w:style w:type=\"paragraph\" w:styleId=\"a3\"><w:name w:val=\"Title\"/></w:style>"
                + "<w:style w:type=\"paragraph\" w:styleId=\"Chapter\"><w:name w:val=\"章\"/><w:pPr><w:outlineLvl w:val=\"1\"/></w:pPr></w:style>"
                + "</w:styles>",
            "word/document.xml": docx(
                "<w:p><w:pPr><w:pStyle w:val=\"a3\"/></w:pPr><w:r><w:t>剧本</w:t></w:r></w:p>"
                + "<w:p><w:pPr><w:pStyle w:val=\"1\"/></w:pPr><w:r><w:t>第一场</w:t></w:r></w:p>"
                + "<w:p><w:pPr><w:pStyle w:val=\"Chapter\"/></w:pPr><w:r><w:t>二</w:t></w:r></w:p>"
                + "<w:p><w:pPr><w:pStyle w:val=\"Heading3\"/></w:pPr><w:r><w:t>三</w:t></w:r></w:p>",
            ),
        };
        expect(readDocxParagraphs(parts)).toEqual([
            { text: "剧本", headingLevel: 0 },
            { text: "第一场", headingLevel: 1 },
            { text: "二", headingLevel: 2 },
            { text: "三", headingLevel: 3 },
        ]);
    });

    it("reads a table row as cells joined by a tab", () => {
        const cell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
        const parts = {
            "word/document.xml": docx(`<w:tbl><w:tr>${cell("林")}${cell("你好")}</w:tr><w:tr>${cell("")}${cell("旁白")}</w:tr></w:tbl>`),
        };
        expect(readDocxParagraphs(parts)).toEqual([{ text: "林\t你好" }, { text: "\t旁白" }]);
    });

    it("refuses an archive with no document part", () => {
        expect(() => readDocxParagraphs({})).toThrow();
    });

    it("reads what it can around tags that never close", () => {
        const read = (body: string) => readDocxParagraphs({ "word/document.xml": docx(body) });
        // A table with no end is not a table: its paragraphs read as paragraphs.
        expect(read("<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p>")).toEqual([{ text: "A" }]);
        // After a paragraph with no end only the empty form can still be one.
        expect(read("<w:p><w:r><w:t>lost</w:t></w:r><w:p/><w:p/>")).toEqual([{ text: "" }, { text: "" }]);
        expect(read("<w:p><w:r><w:t>kept</w:t><w:t>cut")).toEqual([]);
        expect(read("<w:p><w:r><w:t>kept</w:t><w:t>cut</w:r></w:p>")).toEqual([{ text: "kept" }]);
    });

    it("takes time in proportion to the document, whatever it holds", () => {
        // Each of these made a lazy pattern start over from every opening tag: 512 KB took ten
        // seconds, and the cost grew with the square. Four megabytes each must now be immediate.
        const size = 4 * 1024 * 1024;
        const fill = (unit: string) => unit.repeat(Math.ceil(size / unit.length));
        const hostile = [
            fill("<w:tbl>"),
            fill("<w:p>"),
            fill("<w:p "),
            `${fill("<w:p ")}>`,
            fill("<w:body>"),
            `<w:p>${fill("<w:t>")}</w:p>`,
            `<w:p>${fill("<w:pPr>")}</w:p>`,
            `<w:p>${fill("<w:pPr><w:outlineLvl ")}</w:p>`,
            `<w:tbl>${fill("<w:tr><w:tc>")}</w:tbl>`,
        ];
        const started = performance.now();
        for (const body of hostile) {
            readDocxParagraphs({ "word/document.xml": docx(body), "word/styles.xml": fill("<w:style w:styleId=\"a\"><w:name ") });
        }
        expect(performance.now() - started).toBeLessThan(5_000);
    });

    it("refuses a document of more paragraphs than an import holds", () => {
        const read = (count: number) => readDocxParagraphs({ "word/document.xml": docx("<w:p/>".repeat(count)) });
        expect(read(1_000)).toHaveLength(1_000);
        expect(() => read(OFFICE_MAX_ITEMS + 1)).toThrow(OfficeTooLargeError);
    });

    it("counts what it walks past as well as what it keeps", () => {
        const over = OFFICE_MAX_ITEMS + 1;
        // Nothing of these reaches the result, and each is a turn of a loop all the same.
        expect(() => readDocxParagraphs({ "word/document.xml": docx("<w:p/>"), "word/styles.xml": "<w:style/>".repeat(over) })).toThrow(OfficeTooLargeError);
        expect(() => readDocxParagraphs({ "word/document.xml": docx(`<w:tbl><w:tr>${"<w:tc/>".repeat(over)}</w:tr></w:tbl>`) })).toThrow(OfficeTooLargeError);
        expect(() => readDocxParagraphs({ "word/document.xml": docx(`<w:tbl><w:tr><w:tc>${"<w:p/>".repeat(over)}</w:tc></w:tr></w:tbl>`) })).toThrow(OfficeTooLargeError);
        expect(() => readDocxParagraphs({ "word/document.xml": docx("<w:tbl/>".repeat(over)) })).toThrow(OfficeTooLargeError);
        expect(() => readDocxParagraphs({ "word/document.xml": docx(`<w:p>${"<w:t/>".repeat(over)}</w:p>`) })).toThrow(OfficeTooLargeError);
    }, 60_000);

    it("reads a table row of many empty cells before a filled one without starting over", () => {
        // The row's text is a run of tabs with something after it: trimming the end with a pattern
        // tried every tab of the run as a start, which is the square of the row.
        const empty = 300_000;
        const started = performance.now();
        const [row] = readDocxParagraphs({
            "word/document.xml": docx(`<w:tbl><w:tr>${"<w:tc/>".repeat(empty)}<w:tc><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc><w:tc/></w:tr></w:tbl>`),
        });
        expect(row.text).toBe(`${"\t".repeat(empty)}x`);
        expect(performance.now() - started).toBeLessThan(5_000);
    });
});

describe("readXlsxSheets", () => {
    const workbook = "<workbook xmlns:r=\"r\"><sheets><sheet name=\"台词\" sheetId=\"1\" r:id=\"rId1\"/><sheet name=\"空\" sheetId=\"2\" r:id=\"rId2\"/></sheets></workbook>";
    const rels = "<Relationships><Relationship Id=\"rId1\" Target=\"worksheets/sheet1.xml\"/><Relationship Id=\"rId2\" Target=\"/xl/worksheets/sheet2.xml\"/></Relationships>";

    it("resolves shared strings, inline strings, numbers and sparse cells", () => {
        const shared = "<sst><si><t>角色</t></si><si><t>台词</t></si><si><r><t>林</t></r><r><t>檎</t></r></si>"
            + "<si><t>こんにちは</t><rPh sb=\"0\" eb=\"1\"><t>コンニチハ</t></rPh></si></sst>";
        const sheet = "<worksheet><sheetData>"
            + "<row r=\"1\"><c r=\"A1\" t=\"s\"><v>0</v></c><c r=\"B1\" t=\"s\"><v>1</v></c></row>"
            + "<row r=\"3\"><c r=\"A3\" t=\"s\"><v>2</v></c><c r=\"C3\" t=\"inlineStr\"><is><t>a&lt;b</t></is></c></row>"
            + "<row r=\"4\"><c r=\"B4\" t=\"s\"><v>3</v></c><c r=\"D4\"><v>42</v></c></row>"
            + "</sheetData></worksheet>";
        const sheets = readXlsxSheets({
            "xl/workbook.xml": workbook,
            "xl/_rels/workbook.xml.rels": rels,
            "xl/sharedStrings.xml": shared,
            "xl/worksheets/sheet1.xml": sheet,
            "xl/worksheets/sheet2.xml": "<worksheet><sheetData/></worksheet>",
        });
        expect(sheets).toEqual([
            { name: "台词", rows: [["角色", "台词"], [], ["林檎", "", "a<b"], ["", "こんにちは", "", "42"]] },
            { name: "空", rows: [] },
        ]);
    });

    it("knows which parts it needs", () => {
        expect(isXlsxPart("xl/worksheets/sheet3.xml")).toBe(true);
        expect(isXlsxPart("xl/worksheets/_rels/sheet3.xml.rels")).toBe(false);
        expect(isXlsxPart("xl/media/image1.png")).toBe(false);
    });

    it("rejects worksheet coordinates outside the XLSX grid", () => {
        const read = (sheetData: string) => readXlsxSheets({
            "xl/workbook.xml": workbook,
            "xl/_rels/workbook.xml.rels": rels,
            "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${sheetData}</sheetData></worksheet>`,
        });

        expect(() => read('<row r="0"/>')).toThrow();
        expect(() => read('<row r="999999999999999999999999"/>')).toThrow();
        expect(() => read('<row r="1048577"/>')).toThrow();
        expect(() => read('<row r="1"><c r="XFE1"><v>1</v></c></row>')).toThrow();
        expect(() => read('<row r="1"><c r="A1048577"><v>1</v></c></row>')).toThrow();
        expect(read('<row r="1"><c r="XFD1"><v>1</v></c></row>')[0].rows[0]).toHaveLength(16_384);
    });

    const readSheet = (sheetData: string, shared?: string) => readXlsxSheets({
        "xl/workbook.xml": workbook,
        "xl/_rels/workbook.xml.rels": rels,
        ...(shared === undefined ? {} : { "xl/sharedStrings.xml": shared }),
        "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${sheetData}</sheetData></worksheet>`,
        "xl/worksheets/sheet2.xml": `<worksheet><sheetData>${sheetData}</sheetData></worksheet>`,
    });

    it("refuses a sheet whose cell positions ask for more cells than an import holds", () => {
        // 500 rows of one cell in the last column: a few kilobytes that used to read into eight
        // million strings.
        const rows = Array.from({ length: 500 }, (_unused, index) => `<row r="${index + 1}"><c r="XFD${index + 1}"><v>1</v></c></row>`).join("");
        expect(() => readSheet(rows)).toThrow(OfficeTooLargeError);
        // The same reach in rows: each sheet alone fits, the workbook does not.
        expect(() => readSheet('<row r="1048576"><c r="A1048576"><v>1</v></c></row>')).toThrow(OfficeTooLargeError);
    });

    it("refuses one shared string repeated into more text than an import holds", () => {
        const shared = `<sst><si><t>${"x".repeat(1024 * 1024)}</t></si></sst>`;
        const cell = (row: number) => `<row r="${row}"><c r="A${row}" t="s"><v>0</v></c></row>`;
        expect(readSheet(cell(1), shared)[0].rows[0][0]).toHaveLength(1024 * 1024);
        expect(() => readSheet(Array.from({ length: 20 }, (_unused, index) => cell(index + 1)).join(""), shared)).toThrow(OfficeTooLargeError);
    });

    it("counts what it walks past as well as what it keeps", () => {
        const over = OFFICE_MAX_ITEMS + 1;
        // Empty cells, cells and rows that name a place already filled, and text runs with no text.
        // (A row ends at the grid's last column, so the empty cells are spread over rows.)
        expect(() => readSheet(`<row>${"<c/>".repeat(16_000)}</row>`.repeat(Math.ceil(over / 16_000)))).toThrow(OfficeTooLargeError);
        expect(() => readSheet(`<row r="1">${'<c r="A1"/>'.repeat(over)}</row>`)).toThrow(OfficeTooLargeError);
        expect(() => readSheet('<row r="1"/>'.repeat(over))).toThrow(OfficeTooLargeError);
        expect(() => readSheet(`<row r="1"><c r="A1" t="inlineStr"><is>${"<t/>".repeat(over)}</is></c></row>`)).toThrow(OfficeTooLargeError);
        expect(() => readSheet("", `<sst><si>${"<t/>".repeat(over)}</si></sst>`)).toThrow(OfficeTooLargeError);
        // The parts that only say where the sheets are.
        expect(() => readXlsxSheets({ "xl/workbook.xml": workbook, "xl/_rels/workbook.xml.rels": "<Relationship/>".repeat(over) })).toThrow(OfficeTooLargeError);
        expect(() => readXlsxSheets({ "xl/workbook.xml": "<sheet/>".repeat(over) })).toThrow(OfficeTooLargeError);
    }, 60_000);

    it("reads a worksheet part once, however many sheets name it", () => {
        const twice = "<workbook xmlns:r=\"r\"><sheets><sheet name=\"a\" r:id=\"rId1\"/><sheet name=\"b\" r:id=\"rId1\"/></sheets></workbook>";
        expect(() => readXlsxSheets({
            "xl/workbook.xml": twice,
            "xl/_rels/workbook.xml.rels": rels,
            "xl/worksheets/sheet1.xml": "<worksheet><sheetData/></worksheet>",
        })).toThrow(/same worksheet/);
    });

    it("counts a blank cell that only carries a style as one cell, not as the row up to it", () => {
        const rows = Array.from({ length: 2_000 }, (_unused, index) => `<row r="${index + 1}"><c r="A${index + 1}"><v>${index}</v></c><c r="XFD${index + 1}" s="3"/></row>`).join("");
        const sheets = readSheet(rows);
        expect(sheets[0].rows).toHaveLength(2_000);
        expect(sheets[0].rows[1_999]).toEqual(["1999"]);
    });

    it("takes time in proportion to the sheet, whatever it holds", () => {
        const size = 4 * 1024 * 1024;
        const fill = (unit: string) => unit.repeat(Math.ceil(size / unit.length));
        const started = performance.now();
        for (const data of [fill("<row>"), fill("<row "), `<row r="1">${fill("<c>")}</row>`, `<row r="1"><c r="A1" t="inlineStr"><is>${fill("<rPh>")}</is></c></row>`, `<row r="1"><c r="A1">${fill("<v>")}</c></row>`]) {
            readSheet(data, fill("<si><t>"));
        }
        readXlsxSheets({ "xl/workbook.xml": fill("<sheet "), "xl/_rels/workbook.xml.rels": fill("<Relationship ") });
        readXlsxSheets({ "xl/workbook.xml": workbook, "xl/worksheets/sheet1.xml": fill("<sheetData>") });
        expect(performance.now() - started).toBeLessThan(5_000);
    });
});

describe("decodeXmlEntities", () => {
    it("decodes named and numeric entities", () => {
        expect(decodeXmlEntities("&lt;&#x6797;&#26519;&quot;&apos;&amp;")).toBe("<林林\"'&");
    });
});
