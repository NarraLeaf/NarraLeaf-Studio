import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
    app: { getPath: () => os.tmpdir() },
    safeStorage: { isEncryptionAvailable: () => false },
    dialog: {},
}));

let picked = "";
vi.mock("../fileDialog", () => ({
    dialogTranslator: () => ({ t: (key: string) => key }),
    showSaveDialog: async () => ({ canceled: false, filePath: picked }),
}));

const { isInsideFolder, SigningGeneratePlayerKeyHandler } = await import("./signingAction");

describe("where a new Player publisher key may be saved", () => {
    let root: string;

    beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), "nls-player-key-"));
        await fs.mkdir(path.join(root, "game", "keys"), { recursive: true });
    });

    afterEach(async () => {
        await fs.rm(root, { recursive: true, force: true });
    });

    const generate = () => new SigningGeneratePlayerKeyHandler().handle({
        getProps: () => ({ projectPath: path.join(root, "game") }),
        app: { storageManager: { getNamespacePath: () => path.join(root, "vault") } },
    } as never, { label: "Studio" });

    it("is refused inside the project, which is what gets shared", async () => {
        picked = path.join(root, "game", "keys", "studio.pem");
        expect(await generate()).toMatchObject({ success: false, error: "build.signing.generateKeyInProject" });
        await expect(fs.access(picked)).rejects.toThrow();
    });

    it("is written anywhere else", async () => {
        picked = path.join(root, "studio.pem");
        await generate();
        expect(await fs.readFile(picked, "utf-8")).toContain("PRIVATE KEY");
    });

    it("is judged by folders, not by how a name starts", () => {
        const game = path.join(root, "game");
        expect(isInsideFolder(game, path.join(game, "a.pem"))).toBe(true);
        expect(isInsideFolder(game, path.join(root, "game-keys", "a.pem"))).toBe(false);
        expect(isInsideFolder(game, path.join(game, "..notes", "a.pem"))).toBe(true);
    });
});
