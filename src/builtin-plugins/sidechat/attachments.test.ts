import { describe, expect, it } from "vitest";
import {
    MAX_TEXT_FILE_CHARS,
    clipboardFiles,
    formatAttachmentSize,
    readAttachmentFile,
} from "./attachments";

function textFile(content: string, name = "notes.txt", type = "text/plain"): File {
    return new File([content], name, { type });
}

describe("reading chat attachments", () => {
    it("reads a text file into UTF-8 attachment content", async () => {
        const result = await readAttachmentFile(textFile("line one\nline two", "notes.md", "text/markdown"));
        expect(result).toEqual({
            ok: true,
            attachment: {
                kind: "file",
                name: "notes.md",
                mimeType: "text/markdown",
                content: "line one\nline two",
                size: 17,
            },
        });
    });

    it("cuts a long text file and marks it truncated", async () => {
        const result = await readAttachmentFile(textFile("x".repeat(MAX_TEXT_FILE_CHARS + 20)));
        expect(result.ok && result.attachment.truncated).toBe(true);
        expect(result.ok && result.attachment.content).toHaveLength(MAX_TEXT_FILE_CHARS);
    });

    it("refuses binary files instead of putting their bytes into the prompt", async () => {
        const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0x01])], "manual.pdf", {
            type: "application/pdf",
        });
        expect(await readAttachmentFile(pdf)).toEqual({ ok: false, error: "unsupported", name: "manual.pdf" });

        const binary = new File([new Uint8Array([0x00, 0x01, 0x02])], "blob.dat", {
            type: "application/octet-stream",
        });
        expect(await readAttachmentFile(binary)).toMatchObject({ ok: false, error: "unsupported" });
    });

    it("keeps a small pasted GIF and gives a blank pasted image a name", async () => {
        const bytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
        const file = new File([bytes], "", { type: "image/gif" });
        const result = await readAttachmentFile(file, 2);
        expect(result.ok).toBe(true);
        if (!result.ok) {
            return;
        }
        expect(result.attachment).toMatchObject({
            kind: "image",
            name: "image-3.gif",
            mimeType: "image/gif",
            size: bytes.length,
        });
        expect(Array.from(atob(result.attachment.content), character => character.charCodeAt(0))).toEqual([...bytes]);
    });

    it("takes file items from a paste, and falls back to the file list when items have none", () => {
        const file = textFile("hello", "hello.txt");
        const fromItems = {
            items: [{ kind: "file", getAsFile: () => file }],
            files: [],
        } as unknown as Pick<DataTransfer, "items" | "files">;
        expect(clipboardFiles(fromItems)).toEqual([file]);

        const fromFiles = {
            items: [{ kind: "string", getAsFile: () => null }],
            files: [file],
        } as unknown as Pick<DataTransfer, "items" | "files">;
        expect(clipboardFiles(fromFiles)).toEqual([file]);
        expect(clipboardFiles(null)).toEqual([]);
    });

    it("formats attachment sizes compactly", () => {
        expect(formatAttachmentSize(0)).toBe("0 B");
        expect(formatAttachmentSize(512)).toBe("512 B");
        expect(formatAttachmentSize(1536)).toBe("1.5 KB");
        expect(formatAttachmentSize(2 * 1024 * 1024)).toBe("2.0 MB");
    });
});
