import { afterEach, describe, expect, it, vi } from "vitest";
import { FsRejectErrorCode } from "@shared/types/os";
import { BaseFileSystemService } from "../core/FileSystem";
import type { WorkspaceContext } from "../services";
import { collectTransfer } from "@/lib/team/teamTransfer";
import { createTeamFilePorts, teamKeptPath, teamScratchPath } from "./teamFilePorts";
import { changesSince } from "./teamFileSync";

vi.mock("@/lib/team/teamTransfer", () => ({
    collectTransfer: vi.fn(async () => ({ ok: false })),
    listTransfers: vi.fn(async () => []),
    offerTransfer: vi.fn(async () => ({ ok: false })),
}));

const file = { name: "notes", ext: ".txt", type: "file", fileName: "notes.txt" } as const;
const otherFile = { name: "other", ext: ".txt", type: "file", fileName: "other.txt" } as const;
const directory = { name: "editor", ext: null, type: "directory", fileName: "editor" } as const;
const failure = (code = FsRejectErrorCode.IO_ERROR) => ({
    ok: false as const,
    error: { code, message: "disk I/O error" },
});
const bytes = new TextEncoder().encode("new content");
const reference = new Map([["notes.txt", "old digest"]]);

function ports() {
    const ctx = { project: { getConfig: () => ({ projectPath: "/project" }) } } as unknown as WorkspaceContext;
    return createTeamFilePorts(ctx, { remoteOrigin: "local", project: "project" });
}

afterEach(() => vi.restoreAllMocks());

describe("Team file writes", () => {
    it("writes and removes only files the project shares", async () => {
        const write = vi.spyOn(BaseFileSystemService, "writeRaw").mockResolvedValue({ ok: true, data: undefined } as never);
        const remove = vi.spyOn(BaseFileSystemService, "deleteFile").mockResolvedValue({ ok: true, data: undefined } as never);
        vi.spyOn(BaseFileSystemService, "createDir").mockResolvedValue({ ok: true, data: undefined } as never);
        const port = ports();

        for (const path of [
            ".git/config", ".GIT/config", ".git./config", ".nlstudio/build/last-run.json", "../outside.txt", "editor/story/index.json",
            "Editor/variables.json", "Editor/localization/ja.json", "Assets/content/aa/bb/cc",
        ]) {
            await expect(port.write(path, bytes), path).rejects.toThrow("Not a file this project shares");
            await expect(port.remove(path), path).rejects.toThrow("Not a file this project shares");
        }
        expect(write).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();

        await port.write("editor/save-schema.json", bytes);
        await port.remove("editor/save-schema.json");
        expect(write).toHaveBeenCalledWith("/project/editor/save-schema.json", bytes);
        expect(remove).toHaveBeenCalledWith("/project/editor/save-schema.json");
    });
});

describe("Team file transfers", () => {
    const TRANSFER = "3f2b8c1e-6a4d-4e0b-9c57-0d1e2f3a4b5c";
    const DIGEST = "a".repeat(64);

    it("collects into the inbox, under the transfer's own name", async () => {
        const createDir = vi.spyOn(BaseFileSystemService, "createDir").mockResolvedValue({ ok: true, data: undefined } as never);
        expect(await ports().collect("icon.png", { transferId: TRANSFER, digest: DIGEST, size: 9 })).toBeNull();
        expect(createDir).toHaveBeenCalledWith("/project/.nlstudio/team/inbox");
        expect(collectTransfer).toHaveBeenCalledWith(expect.objectContaining({
            transferId: TRANSFER,
            destination: `/project/.nlstudio/team/inbox/${TRANSFER}`,
        }));
    });

    it("makes no folder and asks for nothing when the server's name for a transfer is not one", async () => {
        const createDir = vi.spyOn(BaseFileSystemService, "createDir").mockResolvedValue({ ok: true, data: undefined } as never);
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        vi.mocked(collectTransfer).mockClear();
        for (const transferId of [
            "../../../.git/hooks/evil/file",
            "..",
            "a/b",
            "a\\b",
            "",
            "NUL",
            TRANSFER.toUpperCase(),
            `${TRANSFER}.`,
            `${TRANSFER}/x`,
            `${TRANSFER}::$DATA`,
        ]) {
            expect(teamScratchPath("inbox", transferId), transferId).toBeNull();
            expect(await ports().collect("icon.png", { transferId, digest: DIGEST, size: 9 }), transferId).toBeNull();
        }
        expect(createDir).not.toHaveBeenCalled();
        expect(collectTransfer).not.toHaveBeenCalled();
    });
});

describe("bytes put aside for the author", () => {
    const NAME = "0123456789abcdef".repeat(4);

    it("are kept under the digest they were put aside by, read back, and cleared when nothing describes them", async () => {
        const createDir = vi.spyOn(BaseFileSystemService, "createDir").mockResolvedValue({ ok: true, data: undefined } as never);
        const writeRaw = vi.spyOn(BaseFileSystemService, "writeRaw").mockResolvedValue({ ok: true, data: undefined } as never);
        const bytes = new Uint8Array([1, 2, 3]);
        await ports().keepAside!(NAME, bytes);
        expect(createDir).toHaveBeenCalledWith("/project/.nlstudio/team/kept");
        expect(writeRaw).toHaveBeenCalledWith(`/project/.nlstudio/team/kept/${NAME}`, bytes);

        vi.spyOn(BaseFileSystemService, "readRaw").mockResolvedValue({ ok: true, data: bytes } as never);
        expect(await ports().readAside!(NAME)).toEqual(bytes);

        const other = "f".repeat(64);
        vi.spyOn(BaseFileSystemService, "list").mockResolvedValue({ ok: true, data: [{ fileName: NAME, type: "file" }, { fileName: other, type: "file" }] } as never);
        const deleteFile = vi.spyOn(BaseFileSystemService, "deleteFile").mockResolvedValue({ ok: true, data: undefined } as never);
        await ports().sweepAside!(new Set([NAME]));
        expect(deleteFile.mock.calls.map(([path]) => path)).toEqual([`/project/.nlstudio/team/kept/${other}`]);
    });

    it("keeps and reads nothing under a name that is not a digest", async () => {
        // The name comes out of asset records, which another machine can have written.
        const createDir = vi.spyOn(BaseFileSystemService, "createDir").mockResolvedValue({ ok: true, data: undefined } as never);
        const writeRaw = vi.spyOn(BaseFileSystemService, "writeRaw").mockResolvedValue({ ok: true, data: undefined } as never);
        const readRaw = vi.spyOn(BaseFileSystemService, "readRaw").mockResolvedValue({ ok: true, data: new Uint8Array([1]) } as never);
        for (const name of ["../../../.git/config", "..", "a/b", "", "NUL", NAME.toUpperCase(), `${NAME}.`, `${NAME}/x`, NAME.slice(1)]) {
            expect(teamKeptPath(name), name).toBeNull();
            await ports().keepAside!(name, new Uint8Array([1]));
            expect(await ports().readAside!(name), name).toBeNull();
        }
        expect(createDir).not.toHaveBeenCalled();
        expect(writeRaw).not.toHaveBeenCalled();
        expect(readRaw).not.toHaveBeenCalled();
    });
});

describe("Team file scan failures", () => {
    it.each(["whole", "all"] as const)("stops a %s scan when the project directory cannot be listed", async scope => {
        vi.spyOn(BaseFileSystemService, "list").mockResolvedValue(failure());
        const submit = vi.fn();
        const scan = async () => {
            for (const change of await changesSince(ports(), reference, scope)) submit(change);
        };

        await expect(scan()).rejects.toThrow("disk I/O error");
        expect(submit).not.toHaveBeenCalled();
    });

    it("stops when a listed subdirectory disappears or cannot be listed", async () => {
        vi.spyOn(BaseFileSystemService, "list")
            .mockResolvedValueOnce({ ok: true, data: [file, directory] })
            .mockResolvedValueOnce(failure(FsRejectErrorCode.NOT_FOUND));
        vi.spyOn(BaseFileSystemService, "readRaw").mockResolvedValue({ ok: true, data: bytes });
        const submit = vi.fn();
        const scan = async () => {
            for (const change of await changesSince(ports(), reference, "whole")) submit(change);
        };

        await expect(scan()).rejects.toThrow("disk I/O error");
        expect(submit).not.toHaveBeenCalled();
    });

    it.each(["whole", "all"] as const)("stops a %s scan when a listed file cannot be read", async scope => {
        vi.spyOn(BaseFileSystemService, "list").mockResolvedValue({ ok: true, data: [file] });
        vi.spyOn(BaseFileSystemService, "readRaw").mockResolvedValue(failure(FsRejectErrorCode.PERMISSION_DENIED));
        const submit = vi.fn();
        const scan = async () => {
            for (const change of await changesSince(ports(), reference, scope)) submit(change);
        };

        await expect(scan()).rejects.toThrow("disk I/O error");
        expect(submit).not.toHaveBeenCalled();
    });

    it("stops when reading changed bytes fails after the manifest was built", async () => {
        vi.spyOn(BaseFileSystemService, "list").mockResolvedValue({ ok: true, data: [file, otherFile] });
        let otherReads = 0;
        vi.spyOn(BaseFileSystemService, "readRaw").mockImplementation(async path => {
            if (path.endsWith("other.txt") && ++otherReads === 2) return failure();
            return { ok: true, data: bytes };
        });
        const submit = vi.fn();
        const scan = async () => {
            const agreed = new Map([...reference, ["other.txt", "old digest"]]);
            for (const change of await changesSince(ports(), agreed, "whole")) submit(change);
        };

        await expect(scan()).rejects.toThrow("disk I/O error");
        expect(submit).not.toHaveBeenCalled();
    });

    it("stops an offline scan when new asset bytes cannot be read", async () => {
        vi.spyOn(BaseFileSystemService, "list")
            .mockResolvedValueOnce({ ok: true, data: [{ ...directory, name: "assets", fileName: "assets" }] })
            .mockResolvedValueOnce({ ok: true, data: [{ ...directory, name: "content", fileName: "content" }] })
            .mockResolvedValueOnce({ ok: true, data: [file] });
        vi.spyOn(BaseFileSystemService, "readRaw").mockResolvedValue(failure());
        const submit = vi.fn();
        const scan = async () => {
            for (const change of await changesSince(ports(), new Map(), "all")) submit(change);
        };

        await expect(scan()).rejects.toThrow("disk I/O error");
        expect(submit).not.toHaveBeenCalled();
    });

    it("preserves the missing-file and deliberate-deletion contracts", async () => {
        vi.spyOn(BaseFileSystemService, "readRaw").mockResolvedValue(failure(FsRejectErrorCode.NOT_FOUND));
        vi.spyOn(BaseFileSystemService, "list").mockResolvedValue({ ok: true, data: [] });

        await expect(ports().read("notes.txt")).resolves.toBeNull();
        await expect(changesSince(ports(), reference, "whole")).resolves.toEqual([{ path: "notes.txt", bytes: null }]);
    });

    it("returns changed bytes after successful reads", async () => {
        vi.spyOn(BaseFileSystemService, "list").mockResolvedValue({ ok: true, data: [file] });
        vi.spyOn(BaseFileSystemService, "readRaw").mockResolvedValue({ ok: true, data: bytes });

        await expect(changesSince(ports(), reference, "whole")).resolves.toEqual([{ path: "notes.txt", bytes }]);
    });
});
