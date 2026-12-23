import { describe, expect, it, vi } from "vitest";

import { bytesOf, changesSince, ChunkedFile, contentFor, isAssetMetadataPath, manifestOf, PRESENT, recordedDigests, recordsKeeping, surveySince, TEAM_FILE_READ_LIMIT, type TeamFilePorts } from "./teamFileSync";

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

describe("an asset's content file, which keeps its path when its bytes are replaced", () => {
    const text = (value: string) => new TextEncoder().encode(value);
    const IMAGE = "00000000-0000-4000-8000-0000000000a1";
    const SOUND = "00000000-0000-4000-8000-0000000000a2";
    const IMAGE_FILE = "assets/content/00/00/00000000400080000000000000a1";
    const SOUND_FILE = "assets/content/00/00/00000000400080000000000000a2";
    const IMAGES = "assets/assets.metadata.image.json";
    const SOUNDS = "assets/assets.metadata.audio.json";
    const shard = (records: Record<string, { hash?: unknown; type?: string }>) => JSON.stringify(
        Object.fromEntries(Object.entries(records).map(([id, record]) => [id, { id, name: id, ...record }])),
    );
    const folder = (files: ReadonlyMap<string, string>) => ({
        list: async () => [...files.keys()].sort(),
        read: async (path: string) => (files.has(path) ? text(files.get(path)!) : null),
        digest: async (bytes: Uint8Array) => `d:${new TextDecoder().decode(bytes)}`,
    } as unknown as TeamFilePorts);

    it("is known by the digest its record states, and by nothing where no record states one", async () => {
        const files = new Map([
            [IMAGES, shard({ [IMAGE]: { hash: "h-image" } })],
            [SOUNDS, shard({ [SOUND]: { hash: "" } })],
            [IMAGE_FILE, "pixels"],
            [SOUND_FILE, "samples"],
            ["assets/content/ff/ff/unrecorded", "loose"],
        ]);
        const manifest = await manifestOf(folder(files), "all");
        expect(manifest.get(IMAGE_FILE)).toBe("h-image");
        expect(manifest.get(SOUND_FILE)).toBe(PRESENT);
        expect(manifest.get("assets/content/ff/ff/unrecorded")).toBe(PRESENT);
        // The same files, in the order the folder lists them: only what is known of each changed.
        expect([...manifest.keys()]).toEqual([...files.keys()].sort());
    });

    it("is sent when its record states another digest than was agreed, ahead of the record", async () => {
        // Replaced in place: the path is the asset's id, so nothing about the file's name changed.
        const files = new Map([
            [IMAGES, shard({ [IMAGE]: { hash: "h-new" } })],
            [IMAGE_FILE, "new pixels"],
            ["editor/save-schema.json", "changed too"],
        ]);
        const agreed = new Map([
            [IMAGES, `d:${shard({ [IMAGE]: { hash: "h-old" } })}`],
            [IMAGE_FILE, "h-old"],
            ["editor/save-schema.json", "d:as agreed"],
        ]);
        expect(await changesSince(folder(files), agreed, "all")).toEqual([
            // First: whoever takes the record next already holds the bytes it describes.
            { path: IMAGE_FILE, bytes: text("new pixels"), recorded: "h-new" },
            { path: IMAGES, bytes: text(files.get(IMAGES)!) },
            { path: "editor/save-schema.json", bytes: text("changed too") },
        ]);
    });

    it("is not sent for what a Studio from before this one agreed of it, which says only that it was there", async () => {
        // Every asset of the project would otherwise go up again the first time such a window reconnects.
        const files = new Map([
            [IMAGES, shard({ [IMAGE]: { hash: "h-image" } })],
            [IMAGE_FILE, "pixels"],
        ]);
        const agreed = new Map([[IMAGES, `d:${files.get(IMAGES)!}`], [IMAGE_FILE, PRESENT]]);
        expect(await changesSince(folder(files), agreed, "all")).toEqual([]);
    });

    it("is not sent when nothing states its digest now, though one was agreed", async () => {
        const files = new Map([
            [IMAGES, shard({ [IMAGE]: {} })],
            [IMAGE_FILE, "pixels"],
        ]);
        const agreed = new Map([[IMAGES, `d:${files.get(IMAGES)!}`], [IMAGE_FILE, "h-image"]]);
        expect(await changesSince(folder(files), agreed, "all")).toEqual([]);
    });

    it("is sent as a new file with what its record states, and without when nothing does", async () => {
        const files = new Map([
            [IMAGES, shard({ [IMAGE]: { hash: "h-image" } })],
            [IMAGE_FILE, "pixels"],
            [SOUND_FILE, "samples"],
        ]);
        const agreed = new Map([[IMAGES, `d:${files.get(IMAGES)!}`]]);
        expect(await changesSince(folder(files), agreed, "all")).toEqual([
            { path: IMAGE_FILE, bytes: text("pixels"), recorded: "h-image" },
            { path: SOUND_FILE, bytes: text("samples") },
        ]);
    });

    it("gives records as one side has them, but for the assets named: those as the other side has them", () => {
        const read = (bytes: Uint8Array | null) => (bytes === null ? null : JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>);
        const mine = text(shard({ [IMAGE]: { hash: "h-mine" }, [SOUND]: { hash: "h-sound" } }));
        const theirs = text(shard({ [IMAGE]: { hash: "h-theirs" } }));
        // Nothing named: every record is the first side's.
        expect(read(recordsKeeping(mine, theirs, new Set()))).toEqual(read(mine));
        // One named that the other side has: that record is theirs, and the rest is not touched.
        expect(read(recordsKeeping(mine, theirs, new Set([IMAGE_FILE])))).toEqual(read(text(shard({ [IMAGE]: { hash: "h-theirs" }, [SOUND]: { hash: "h-sound" } }))));
        // One named that the other side does not have, or when it has no records at all: no record of it.
        expect(read(recordsKeeping(mine, theirs, new Set([SOUND_FILE])))).toEqual(read(text(shard({ [IMAGE]: { hash: "h-mine" } }))));
        expect(read(recordsKeeping(mine, null, new Set([IMAGE_FILE, SOUND_FILE])))).toEqual({});
        expect(read(recordsKeeping(mine, text("not json"), new Set([IMAGE_FILE])))).toEqual(read(text(shard({ [SOUND]: { hash: "h-sound" } }))));
        // Not records: nothing to give.
        expect(recordsKeeping(text("not json"), theirs, new Set([IMAGE_FILE]))).toBeNull();
        expect(recordsKeeping(text("[]"), theirs, new Set())).toBeNull();
        // An id that is no asset's is carried as it is, and none is assigned through.
        const odd = recordsKeeping(text('{"__proto__":{"hash":"h"},"note":1}'), theirs, new Set([IMAGE_FILE]));
        expect(new TextDecoder().decode(odd!)).toBe('{"__proto__":{"hash":"h"},"note":1}');
    });

    it("reads no digest for a folder of files, nor from a record that is not one", async () => {
        const model = "00000000-0000-4000-8000-0000000000a3";
        expect(recordedDigests(text(shard({ [IMAGE]: { hash: "h-image" }, [model]: { hash: "h-listing", type: "model" } })))).toEqual(new Map([[IMAGE_FILE, "h-image"]]));
        expect(recordedDigests(text(JSON.stringify({ [IMAGE]: "not a record", "../../escape": { hash: "h" }, [SOUND]: { hash: 7 } })))).toEqual(new Map());
        expect(recordedDigests(text("not json"))).toEqual(new Map());
        expect(recordedDigests(text("[]"))).toEqual(new Map());
        expect(isAssetMetadataPath(IMAGES)).toBe(true);
        expect(isAssetMetadataPath("assets/assets.order.image.json")).toBe(false);
        expect(isAssetMetadataPath("editor/assets.metadata.image.json")).toBe(false);
    });
});

describe("files the project folder holds that are not sent", () => {
    const text = (value: string) => new TextEncoder().encode(value);
    const folder = (files: ReadonlyMap<string, string>) => ({
        list: async () => [...files.keys()],
        read: async (path: string) => (files.has(path) ? text(files.get(path)!) : null),
        digest: async (bytes: Uint8Array) => `d:${new TextDecoder().decode(bytes)}`,
    } as unknown as TeamFilePorts);

    it("reports a file left out for its name, with the reason, and sends the rest", async () => {
        const files = new Map([
            ["scripts/intro.ts", "new"],
            ["scripts/notes~1.ts", "kept back"],
            ["scripts/aux.ts", "kept back"],
            ["Dist/readme.txt", "kept back"],
        ]);
        const survey = await surveySince(folder(files), new Map(), "whole");

        expect(survey.changes).toEqual([{ path: "scripts/intro.ts", bytes: text("new") }]);
        expect(survey.unshared).toEqual([
            { path: "scripts/notes~1.ts", reason: "short-name", part: "notes~1.ts" },
            { path: "scripts/aux.ts", reason: "device-name", part: "aux.ts" },
            { path: "Dist/readme.txt", reason: "reserved" },
        ]);
        // The same answer when every file of the project is looked at, as after working offline.
        expect((await surveySince(folder(files), new Map(), "all")).unshared).toEqual(survey.unshared);
    });

    it("reports nothing that travels another way", async () => {
        // Documents travel as operations, stories as rows, comments as the server's threads; the
        // ignore file is each machine's own. None of them is sent whole, and none is kept back.
        const files = new Map([
            ["editor/story/index.json", "{}"],
            ["editor/story/stories/00000000-0000-4000-8000-000000000001/storydoc.json", "{}"],
            ["editor/story-comments.json", "{}"],
            ["editor/services/character.json", "{}"],
            ["assets/content/0123abcd", "bytes"],
            [".loreignore", ""],
        ]);
        expect((await surveySince(folder(files), new Map(), "whole")).unshared).toEqual([]);
        expect((await surveySince(folder(files), new Map(), "all")).unshared).toEqual([]);
    });
});

describe("two spellings of one file, in what a look at the folder finds", () => {
    const text = (value: string) => new TextEncoder().encode(value);
    const FIRST = "scripts/intro.ts";
    const SECOND = "Scripts/INTRO.ts";
    /** A folder: on a disk that keeps one file for two spellings of a name, or one that tells them apart. */
    const folder = (files: ReadonlyMap<string, string>, foldsNames: boolean) => {
        const spelled = (path: string) => (foldsNames ? [...files.keys()].find(held => held.toLowerCase().normalize("NFC") === path.toLowerCase().normalize("NFC")) ?? path : path);
        return {
            list: async () => [...files.keys()],
            read: async (path: string) => (files.has(spelled(path)) ? text(files.get(spelled(path))!) : null),
            digest: async (bytes: Uint8Array) => `d:${new TextDecoder().decode(bytes)}`,
        } as unknown as TeamFilePorts;
    };

    it("does not read the spelling a disk keeps no file of its own for as a file that was removed", async () => {
        const agreed = new Map([[FIRST, "d:first"], [SECOND, "d:second"]]);
        const survey = await surveySince(folder(new Map([[FIRST, "first"]]), true), agreed, "whole");

        expect(survey.changes).toEqual([]);
        expect([...survey.merged]).toEqual([[SECOND, FIRST]]);
        expect(survey.unshared).toEqual([{ path: SECOND, reason: "respelled", sharedAs: FIRST }]);
        // No file of its own: nothing here is this machine's alone.
        expect(survey.heldBack).toEqual([]);
        // Whichever of the two names the folder lists the one file under.
        const other = await surveySince(folder(new Map([[SECOND, "second"]]), true), agreed, "all");
        expect(other.changes).toEqual([]);
        expect([...other.merged]).toEqual([[FIRST, SECOND]]);
    });

    it("reads it as removed on a disk that tells the two apart", async () => {
        const agreed = new Map([[FIRST, "d:first"], [SECOND, "d:second"]]);
        const survey = await surveySince(folder(new Map([[FIRST, "first"]]), false), agreed, "whole");

        expect(survey.changes).toEqual([{ path: SECOND, bytes: null }]);
        expect([...survey.merged]).toEqual([]);
        expect(survey.unshared).toEqual([]);
    });

    it("does not send a new file that is a second spelling of one still in the folder", async () => {
        const files = new Map([[FIRST, "first"], [SECOND, "second"]]);
        const survey = await surveySince(folder(files, false), new Map([[FIRST, "d:first"]]), "whole");
        expect(survey.changes).toEqual([]);
        expect(survey.unshared).toEqual([{ path: SECOND, reason: "respelled", sharedAs: FIRST }]);
        // And it is named as a file of this machine's own, for whoever replaces the folder.
        expect(survey.heldBack).toEqual([SECOND]);

        // Two made at once: the first is the file, the other a spelling of it.
        const both = await surveySince(folder(files, false), new Map(), "whole");
        expect(both.changes).toEqual([{ path: FIRST, bytes: text("first") }]);
        expect(both.unshared).toEqual([{ path: SECOND, reason: "respelled", sharedAs: FIRST }]);
        expect(both.heldBack).toEqual([SECOND]);

        // Where both were agreed before, both go on being sent.
        const held = await surveySince(folder(new Map([[FIRST, "first"], [SECOND, "edited"]]), false), new Map([[FIRST, "d:first"], [SECOND, "d:second"]]), "whole");
        expect(held.changes).toEqual([{ path: SECOND, bytes: text("edited") }]);
        expect(held.unshared).toEqual([]);
    });

    it("takes an accented letter composed and decomposed for one name, as macOS does", async () => {
        const composed = "scripts/caf\u00e9.ts";
        const decomposed = "scripts/cafe\u0301.ts";
        const agreed = new Map([[composed, "d:first"], [decomposed, "d:second"]]);
        const survey = await surveySince(folder(new Map([[composed, "first"]]), true), agreed, "whole");

        expect(survey.changes).toEqual([]);
        expect([...survey.merged]).toEqual([[decomposed, composed]]);
    });
});

describe("a file given another spelling of its name, in what a look at the folder finds", () => {
    const text = (value: string) => new TextEncoder().encode(value);
    const same = (a: string, b: string) => a.toLowerCase().normalize("NFC") === b.toLowerCase().normalize("NFC");
    /** A folder: on a disk that keeps one file for two spellings of a name, or one that tells them apart. */
    const folder = (files: ReadonlyMap<string, string>, foldsNames: boolean) => {
        const spelled = (path: string) => (foldsNames ? [...files.keys()].find(held => same(held, path)) ?? path : path);
        return {
            list: async () => [...files.keys()],
            read: async (path: string) => (files.has(spelled(path)) ? text(files.get(spelled(path))!) : null),
            digest: async (bytes: Uint8Array) => `d:${new TextDecoder().decode(bytes)}`,
        } as unknown as TeamFilePorts;
    };

    it("removes the old name before it puts the new, on either kind of disk", async () => {
        const agreed = new Map([["scripts/a.ts", "d:a"], ["scripts/intro.ts", "d:same"], ["scripts/z.ts", "d:z"]]);
        for (const foldsNames of [true, false]) {
            const files = new Map([["scripts/Intro.ts", "same"], ["scripts/a.ts", "a, edited"], ["scripts/new.ts", "new"]]);
            const survey = await surveySince(folder(files, foldsNames), agreed, "whole");
            expect({ foldsNames, changes: survey.changes }).toEqual({
                foldsNames,
                changes: [
                    { path: "scripts/intro.ts", bytes: null },
                    { path: "scripts/Intro.ts", bytes: text("same"), respells: "scripts/intro.ts" },
                    { path: "scripts/a.ts", bytes: text("a, edited") },
                    { path: "scripts/new.ts", bytes: text("new") },
                    { path: "scripts/z.ts", bytes: null },
                ],
            });
            expect(survey.unshared).toEqual([]);
            expect([...survey.merged]).toEqual([]);
        }
    });

    it("sends a renamed file's new content with its new name", async () => {
        const survey = await surveySince(folder(new Map([["scripts/Intro.ts", "edited"]]), true), new Map([["scripts/intro.ts", "d:same"]]), "all");
        expect(survey.changes).toEqual([
            { path: "scripts/intro.ts", bytes: null },
            { path: "scripts/Intro.ts", bytes: text("edited"), respells: "scripts/intro.ts" },
        ]);
    });

    it("reads a file under another spelling of a folder as the agreed file, where the disk answers for both", async () => {
        const agreed = new Map([["Scripts/intro.ts", "d:same"], ["Scripts/Deep/a.ts", "d:a"]]);
        const unchanged = await surveySince(folder(new Map([["scripts/intro.ts", "same"], ["scripts/deep/a.ts", "a"]]), true), agreed, "whole");
        expect(unchanged).toEqual({ changes: [], unshared: [], merged: new Map(), heldBack: [] });

        // Edited, it is sent under the path that was agreed.
        const edited = await surveySince(folder(new Map([["scripts/intro.ts", "edited"], ["scripts/deep/a.ts", "a"]]), true), agreed, "whole");
        expect(edited.changes).toEqual([{ path: "Scripts/intro.ts", bytes: text("edited") }]);

        // On a disk that tells the names apart the folder was renamed, and that is what is sent.
        const moved = await surveySince(folder(new Map([["scripts/intro.ts", "same"]]), false), new Map([["Scripts/intro.ts", "d:same"]]), "whole");
        expect(moved.changes).toEqual([
            { path: "Scripts/intro.ts", bytes: null },
            { path: "scripts/intro.ts", bytes: text("same"), respells: "Scripts/intro.ts" },
        ]);
    });

    it("sends a file renamed under such a folder by the folder the project has and the name it was given", async () => {
        // Only the folder's spelling says nothing was renamed. Read as "the agreed file under this
        // disk's name for the folder", a rename of the file itself was never sent - while a file
        // edited in the same look to name it by its new name was.
        const agreed = new Map([["Scripts/intro.ts", "d:module"], ["Scripts/main.ts", "d:import intro"]]);
        const files = new Map([["scripts/Intro.ts", "module"], ["scripts/main.ts", "import Intro"]]);
        const survey = await surveySince(folder(files, true), agreed, "whole");
        expect(survey.changes).toEqual([
            { path: "Scripts/intro.ts", bytes: null },
            { path: "Scripts/Intro.ts", bytes: text("module"), respells: "Scripts/intro.ts" },
            { path: "Scripts/main.ts", bytes: text("import Intro") },
        ]);
        expect(survey.unshared).toEqual([]);

        // Once that is agreed, the file is the agreed one under this disk's name for the folder.
        const after = new Map([["Scripts/Intro.ts", "d:module"], ["Scripts/main.ts", "d:import Intro"]]);
        expect((await surveySince(folder(files, true), after, "whole")).changes).toEqual([]);
    });

    it("does not read two agreed spellings as a rename where the folder lists one of them under its own name for a folder", async () => {
        // A server from before it refused a second spelling holds both. The one file here is the
        // agreed spelling its own name matches; the other is one this disk keeps no file for.
        const agreed = new Map([["Scripts/intro.ts", "d:first"], ["Scripts/Intro.ts", "d:second"]]);
        for (const order of [[...agreed], [...agreed].reverse()]) {
            const survey = await surveySince(folder(new Map([["scripts/Intro.ts", "second"]]), true), new Map(order), "whole");
            expect(survey.changes).toEqual([]);
            expect([...survey.merged]).toEqual([["Scripts/intro.ts", "Scripts/Intro.ts"]]);
            expect(survey.unshared).toEqual([{ path: "Scripts/intro.ts", reason: "respelled", sharedAs: "Scripts/Intro.ts" }]);
        }
    });

    it("renames to one new spelling, and does not send a second made with it", async () => {
        const files = new Map([["scripts/INTRO.ts", "one"], ["scripts/Intro.ts", "two"]]);
        const survey = await surveySince(folder(files, false), new Map([["scripts/intro.ts", "d:same"]]), "whole");
        expect(survey.changes).toEqual([
            { path: "scripts/intro.ts", bytes: null },
            { path: "scripts/INTRO.ts", bytes: text("one"), respells: "scripts/intro.ts" },
        ]);
        expect(survey.unshared).toEqual([{ path: "scripts/Intro.ts", reason: "respelled", sharedAs: "scripts/INTRO.ts" }]);
    });
});
