import { describe, expect, it, vi } from "vitest";

import { bytesOf, changesSince, ChunkedFile, contentFor, PRESENT, TEAM_FILE_READ_LIMIT, type TeamFilePorts } from "./teamFileSync";

describe("a file read from the server a chunk at a time", () => {
    const text = (value: string) => new TextEncoder().encode(value);
    const read = (file: ChunkedFile) => new TextDecoder().decode(file.bytes());

    it("puts the chunks of a file together, and asks for each where the last one ended", () => {
        const file = new ChunkedFile();
        expect(file.take(10, text("abcd"))).toBe("more");
        expect(file.offset).toBe(4);
        expect(file.take(10, text("efgh"))).toBe("more");
        expect(file.take(10, text("ij"))).toBe("whole");
        expect(read(file)).toBe("abcdefghij");
    });

    it("takes an answer that states no size as the whole file, and an empty file as one", () => {
        const unsized = new ChunkedFile();
        expect(unsized.take(undefined, text("abcd"))).toBe("whole");
        expect(read(unsized)).toBe("abcd");
        const empty = new ChunkedFile();
        expect(empty.take(0, new Uint8Array())).toBe("whole");
        expect(empty.bytes()).toHaveLength(0);
        // A server with no more to give ends the file where it is.
        const short = new ChunkedFile();
        expect(short.take(10, text("abcd"))).toBe("more");
        expect(short.take(10, new Uint8Array())).toBe("whole");
        expect(read(short)).toBe("abcd");
    });

    it("refuses a chunk that takes the file past the size announced for it", () => {
        const long = new ChunkedFile();
        expect(long.take(4, text("abcdefgh"))).toBe("refused");
        const later = new ChunkedFile();
        expect(later.take(6, text("abcd"))).toBe("more");
        expect(later.take(6, text("efgh"))).toBe("refused");
    });

    it("refuses a file whose size changes while it is being read", () => {
        // Read for as long as the server cared to raise it, into memory.
        const growing = new ChunkedFile();
        expect(growing.take(8, text("abcd"))).toBe("more");
        expect(growing.take(12, text("efgh"))).toBe("refused");
        const shrinking = new ChunkedFile();
        expect(shrinking.take(8, text("abcd"))).toBe("more");
        expect(shrinking.take(4, new Uint8Array())).toBe("refused");
    });

    it("refuses a file announced as larger than the most it may be", () => {
        expect(new ChunkedFile().take(TEAM_FILE_READ_LIMIT, new Uint8Array(1))).toBe("more");
        expect(new ChunkedFile().take(TEAM_FILE_READ_LIMIT + 1, new Uint8Array(1))).toBe("refused");
        // What a note said its file's size is, is the most that is read for it.
        expect(new ChunkedFile(4).take(4, text("abcd"))).toBe("whole");
        expect(new ChunkedFile(4).take(5, text("a"))).toBe("refused");
        expect(new ChunkedFile(4).take(undefined, text("abcde"))).toBe("refused");
        for (const size of [-1, 1.5, Number.MAX_SAFE_INTEGER + 2]) {
            expect(new ChunkedFile().take(size, new Uint8Array())).toBe("refused");
        }
    });
});

describe("Team whole-file content", () => {
    const ports = {
        offer: vi.fn(),
        collect: vi.fn(),
    } as unknown as TeamFilePorts;

    it("preserves a UTF-8 byte order mark when a whole file travels inline", async () => {
        const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("Hello, 世界\n")]);
        const content = await contentFor(ports, "notes.txt", bytes);

        expect(content).not.toBe("unsendable");
        if (content === "unsendable") throw new Error("File could not be sent");
        expect(content).toEqual({ encoding: "utf8", data: "\ufeffHello, 世界\n" });
        expect(await bytesOf(ports, "notes.txt", content)).toEqual(bytes);
    });

    it("sends an authority document with a byte order mark as JSON text", async () => {
        const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("{}")]);

        expect(await contentFor(ports, "editor/services/character.json", bytes)).toEqual({
            encoding: "utf8",
            data: "{}",
        });
    });

    it("round-trips binary files and transfers large files", async () => {
        const binary = new Uint8Array([0, 0xff, 0x80, 1]);
        const inline = await contentFor(ports, "sample.bin", binary);
        expect(inline).toEqual({ encoding: "base64", data: "AP+AAQ==" });
        if (inline === "unsendable") throw new Error("File could not be sent");
        expect(await bytesOf(ports, "sample.bin", inline)).toEqual(binary);

        const large = new Uint8Array(64 * 1024 + 1).fill(0x61);
        const transfer = { transferId: "transfer", digest: "digest", size: large.length };
        const transferPorts = {
            offer: vi.fn(async () => transfer),
            collect: vi.fn(async () => large),
        } as unknown as TeamFilePorts;
        const content = await contentFor(transferPorts, "notes.txt", large);
        expect(content).toEqual({ blob: transfer });
        if (content === "unsendable") throw new Error("File could not be sent");
        expect(await bytesOf(transferPorts, "notes.txt", content)).toEqual(large);
    });

    it("does not read a file this Studio no longer shares as one that was removed", async () => {
        // What was agreed may name a path an earlier Studio shared and this one does not look at.
        // Reported as removed, its deletion would be sent to everybody who still holds the file.
        const disk = new Map([["notes.txt", "same"], ["Notes~1.txt", "kept"], ["scripts/aux.ts", "kept"]]);
        const local = {
            list: async () => [...disk.keys()],
            read: async (path: string) => new TextEncoder().encode(disk.get(path)),
            digest: async (bytes: Uint8Array) => `d:${new TextDecoder().decode(bytes)}`,
        } as unknown as TeamFilePorts;
        const agreed = new Map([["notes.txt", "d:same"], ["Notes~1.txt", "d:kept"], ["scripts/aux.ts", "d:kept"], ["gone.txt", "d:gone"]]);

        expect(await changesSince(local, agreed, "all")).toEqual([{ path: "gone.txt", bytes: null }]);
        expect(await changesSince(local, agreed, "whole")).toEqual([{ path: "gone.txt", bytes: null }]);
    });

    it("transfers text that is small on disk and too large for one edit as JSON", async () => {
        const quotes = new Uint8Array(60 * 1024).fill(0x22);
        const transfer = { transferId: "transfer", digest: "digest", size: quotes.length };
        const transferPorts = { offer: vi.fn(async () => transfer) } as unknown as TeamFilePorts;
        expect(await contentFor(transferPorts, "notes.txt", quotes)).toEqual({ blob: transfer });
    });

    it("reports files that cannot be sent or collected", async () => {
        const unavailable = {
            offer: async () => null,
            collect: async () => null,
        } as unknown as TeamFilePorts;
        const large = new Uint8Array(64 * 1024 + 1).fill(0x61);
        const transfer = { transferId: "transfer", digest: "digest", size: large.length };

        expect(await contentFor(unavailable, "editor/services/character.json", new Uint8Array([0]))).toBe("unsendable");
        expect(await contentFor(unavailable, "notes.txt", large)).toBe("unsendable");
        expect(await bytesOf(unavailable, "notes.txt", { blob: transfer })).toBe("unavailable");
    });

    it("reports changed, new and removed files without deleting unreferenced asset content", async () => {
        const text = (value: string) => new TextEncoder().encode(value);
        const files = new Map([
            ["notes.txt", text("new")],
            ["unchanged.txt", text("same")],
            ["new.txt", text("created")],
            ["assets/content/present", text("asset")],
        ]);
        const disk = {
            list: async () => [...files.keys()],
            read: async (path: string) => files.get(path) ?? null,
            digest: async (bytes: Uint8Array) => new TextDecoder().decode(bytes),
        } as unknown as TeamFilePorts;
        const agreed = new Map([
            ["notes.txt", "old"],
            ["unchanged.txt", "same"],
            ["removed.txt", "old"],
            ["assets/content/present", PRESENT],
            ["assets/content/removed", PRESENT],
        ]);

        expect(await changesSince(disk, agreed, "all")).toEqual([
            { path: "notes.txt", bytes: text("new") },
            { path: "new.txt", bytes: text("created") },
            { path: "removed.txt", bytes: null },
        ]);
    });
});
