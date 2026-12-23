import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { packagePlayerGame, resolvePlayerTileImages } from "./packagePlayerGame";
import {
    buildPlayerIndexHtml,
    buildPlayerManifest,
    PLAYER_PACKAGE_BODY_OFFSET,
} from "@shared/player/playerPackage";

let root: string;
let sourceDir: string;

beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "nlstudio-player-"));
    sourceDir = path.join(root, "web");
    await mkdir(path.join(sourceDir, "assets"), { recursive: true });
    await writeFile(
        path.join(sourceDir, "index.html"),
        '<!doctype html><script src="./web.js"></script><script defer src="./renderer.js"></script>',
    );
    await writeFile(path.join(sourceDir, "web.js"), "/* web bridge */");
    await writeFile(path.join(sourceDir, "pack.json"), "{}");
    await writeFile(path.join(sourceDir, "assets", "hello.txt"), "hello");
});

afterEach(async () => {
    await rm(root, { recursive: true, force: true });
});

describe("packagePlayerGame", () => {
    it("writes a .nlgame with manifest first and the player entry document", async () => {
        const packagePath = path.join(root, "game.nlgame");
        const manifest = buildPlayerManifest({
            gameId: "@mewbaka/my-game",
            title: "My Game",
            author: "Mewbaka",
            version: "1.0.0",
            allowQuickStart: true,
        });
        const result = await packagePlayerGame({
            sourceDir,
            packagePath,
            manifest,
            indexHtml: buildPlayerIndexHtml(await readFile(path.join(sourceDir, "index.html"), "utf-8")),
            playerScript: "/* player bridge */",
            createdAt: "2026-12-02T00:00:00.000Z",
        });
        expect(result.fileCount).toBe(5);

        const bytes = await readFile(packagePath);
        expect(bytes.subarray(0, 8).toString("latin1")).toBe("NLGAME\0\x01");
        const indexLength = bytes.readUInt32LE(bytes.byteLength - 4);
        const index = JSON.parse(
            bytes.subarray(bytes.byteLength - 4 - indexLength, bytes.byteLength - 4).toString("utf-8"),
        ) as {
            gameId: string;
            files: { path: string; size: number; sha256: string }[];
        };
        expect(index.gameId).toBe("@mewbaka/my-game");
        expect(index.files[0]?.path).toBe("manifest.json");
        expect(index.files.map(file => file.path)).toContain("player.js");
        expect(index.files.map(file => file.path)).not.toContain("web.js");

        let offset = PLAYER_PACKAGE_BODY_OFFSET;
        for (const file of index.files) {
            const body = bytes.subarray(offset, offset + file.size);
            expect(createHash("sha256").update(body).digest("hex")).toBe(file.sha256);
            if (file.path === "index.html") {
                const html = body.toString("utf-8");
                expect(html).toContain("./player.js");
                expect(html).not.toContain("./web.js");
            }
            if (file.path === "manifest.json") {
                expect(JSON.parse(body.toString("utf-8")).gameId).toBe("@mewbaka/my-game");
            }
            offset += file.size;
        }

        // The web export the manager may also be writing is left exactly as compiled.
        expect(await readFile(path.join(sourceDir, "index.html"), "utf-8")).toContain("./web.js");
    });

    it("carries a tile image and the manifest that names it", async () => {
        const tile = path.join(root, "project-wide.png");
        await writeFile(tile, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
        const packagePath = path.join(root, "tiles.nlgame");
        const manifest = buildPlayerManifest({
            gameId: "@mewbaka/my-game",
            title: "My Game",
            author: "Mewbaka",
            version: "1.0.0",
            allowQuickStart: true,
            icons: { wide: "player/wide.png" },
        });
        await packagePlayerGame({
            sourceDir,
            packagePath,
            manifest,
            indexHtml: buildPlayerIndexHtml(await readFile(path.join(sourceDir, "index.html"), "utf-8")),
            playerScript: "/* player bridge */",
            extraFiles: { "player/wide.png": tile },
        });
        // The site is shared with the web export and the mobile packages, which carry none of this.
        expect(await readdir(sourceDir)).toEqual(["assets", "index.html", "pack.json", "web.js"]);
        const bytes = await readFile(packagePath);
        const indexLength = bytes.readUInt32LE(bytes.byteLength - 4);
        const index = JSON.parse(
            bytes.subarray(bytes.byteLength - 4 - indexLength, bytes.byteLength - 4).toString("utf-8"),
        ) as {
            directories: string[];
            files: { path: string; size: number }[];
        };
        expect(index.directories).toEqual(["assets", "player"]);
        expect(index.files.map(file => file.path)).toContain("player/wide.png");
        const manifestEntry = index.files.find(file => file.path === "manifest.json")!;
        let offset = PLAYER_PACKAGE_BODY_OFFSET;
        for (const file of index.files) {
            if (file.path === "manifest.json") {
                const parsed = JSON.parse(bytes.subarray(offset, offset + manifestEntry.size).toString("utf-8"));
                expect(parsed.icons.wide).toBe("player/wide.png");
            }
            offset += file.size;
        }
    });
});

describe("resolvePlayerTileImages", () => {
    it("finds a project tile and reports a missing one", async () => {
        const projectRoot = path.join(root, "project");
        const wide = path.join(projectRoot, "resources", "player", "wide.png");
        await mkdir(path.dirname(wide), { recursive: true });
        await writeFile(wide, Buffer.from([1, 2, 3]));
        const found = await resolvePlayerTileImages({
            projectRoot,
            tiles: { wide: "resources/player/wide.png", large: "resources/player/large.png" },
        });
        expect(found.icons).toEqual({ wide: "player/wide.png" });
        expect(found.files).toEqual({ "player/wide.png": wide });
        expect(found.warnings).toHaveLength(1);
    });
});
