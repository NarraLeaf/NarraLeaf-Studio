import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { BaseFileSystemService } from "../core/FileSystem";
import type { WorkspaceContext } from "../services";
import { createTeamFilePorts } from "./teamFilePorts";

const transfers = vi.hoisted(() => ({
    collectTransfer: vi.fn(),
    listTransfers: vi.fn(),
    offerTransfer: vi.fn(),
}));
vi.mock("@/lib/team/teamTransfer", () => transfers);

function ports() {
    const ctx = { project: { getConfig: () => ({ projectPath: "/project" }) } } as unknown as WorkspaceContext;
    return createTeamFilePorts(ctx, { remoteOrigin: "https://team.example", project: "project" });
}

/** Paths a server or a teammate can name that are not files a team project shares. */
const OUTSIDE = [
    "../outside.txt",
    "scripts/../../outside.txt",
    "/etc/passwd",
    "C:/Windows/x",
    "scripts\\..\\..\\outside.txt",
    ".nlstudio/team/state.json",
    ".NLStudio/dev-mode/scripts/x.js",
    ".lore/config.toml",
    ".Lore./config.toml",
    ".git/hooks/pre-commit",
    "scripts/node_modules/x/index.js",
    "scripts/main.ts:hidden",
    "NLSTUD~1/team/x",
    "scripts/nul.ts",
    ".loreignore",
    "editor/story/index.json",
];
const bytes = new TextEncoder().encode("content");

describe("the project folder, as a team project's files reach it", () => {
    let createDir: MockInstance<typeof BaseFileSystemService.createDir>;
    let writeRaw: MockInstance<typeof BaseFileSystemService.writeRaw>;
    let deleteFile: MockInstance<typeof BaseFileSystemService.deleteFile>;
    let readRaw: MockInstance<typeof BaseFileSystemService.readRaw>;

    beforeEach(() => {
        createDir = vi.spyOn(BaseFileSystemService, "createDir").mockResolvedValue({ ok: true, data: undefined } as never);
        writeRaw = vi.spyOn(BaseFileSystemService, "writeRaw").mockResolvedValue({ ok: true, data: undefined } as never);
        deleteFile = vi.spyOn(BaseFileSystemService, "deleteFile").mockResolvedValue({ ok: true, data: undefined } as never);
        readRaw = vi.spyOn(BaseFileSystemService, "readRaw").mockResolvedValue({ ok: true, data: bytes } as never);
        transfers.collectTransfer.mockReset().mockResolvedValue({ ok: true });
        transfers.listTransfers.mockReset().mockResolvedValue([]);
    });
    afterEach(() => vi.restoreAllMocks());

    it("writes and removes a file the project shares", async () => {
        await ports().write("scripts/main.ts", bytes);
        expect(writeRaw).toHaveBeenCalledWith("/project/scripts/main.ts", bytes);
        await ports().remove("scripts/main.ts");
        expect(deleteFile).toHaveBeenCalledWith("/project/scripts/main.ts");
        await expect(ports().read("scripts/main.ts")).resolves.toBe(bytes);
    });

    it.each(OUTSIDE)("neither writes nor removes %j, whoever asks", async path => {
        // The last thing between a path somebody else chose and the disk. Every caller asks first;
        // this is what holds when one does not.
        await expect(ports().write(path, bytes)).rejects.toThrow();
        await expect(ports().remove(path)).rejects.toThrow();
        expect(createDir).not.toHaveBeenCalled();
        expect(writeRaw).not.toHaveBeenCalled();
        expect(deleteFile).not.toHaveBeenCalled();
    });

    it.each(["../outside.txt", "scripts/../../outside.txt", ".nlstudio/team/state.json", ".lore/config.toml", "scripts\\..\\..\\x", "scripts/node_modules/x/index.js"])(
        "reads nothing at %j",
        async path => {
            await expect(ports().read(path)).resolves.toBeNull();
            expect(readRaw).not.toHaveBeenCalled();
        },
    );

    it("brings a transfer down under the name the server gave it, inside its own folder", async () => {
        const transfer = { transferId: "0b6f1c1e-6c1d-4f4c-9c41-0d2f3a4b5c6d", digest: "d", size: bytes.length };
        await expect(ports().collect("scripts/big.bin", transfer)).resolves.toBe(bytes);
        expect(transfers.collectTransfer).toHaveBeenCalledWith(expect.objectContaining({
            transferId: transfer.transferId,
            destination: `/project/.nlstudio/team/inbox/${transfer.transferId}`,
        }));
        expect(deleteFile).toHaveBeenCalledWith(`/project/.nlstudio/team/inbox/${transfer.transferId}`);
    });

    it.each(["../../../outside", "..", ".", "a/b", "a\\b", "", " ", "a b", "C:x", "x.", "inbox/../../../scripts/main.ts", "nul.txt"])(
        "brings nothing down for a transfer named %j",
        async transferId => {
            // The name is the server's, and it is where the bytes are written before they are read
            // back and the file deleted. One that climbs wrote and then deleted a file anywhere.
            await expect(ports().collect("scripts/big.bin", { transferId, digest: "d", size: bytes.length })).resolves.toBeNull();
            expect(transfers.collectTransfer).not.toHaveBeenCalled();
            expect(createDir).not.toHaveBeenCalled();
            expect(readRaw).not.toHaveBeenCalled();
            expect(deleteFile).not.toHaveBeenCalled();
        },
    );
});
