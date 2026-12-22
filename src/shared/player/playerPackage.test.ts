import { describe, expect, it } from "vitest";
import {
    buildPlayerIndexHtml,
    buildPlayerManifest,
    derivePlayerGameId,
    derivePlayerPublisher,
    isSafePlayerPackagePath,
    playerImageMediaType,
    playerTileExtension,
    readPlayerProjectSettings,
} from "./playerPackage";

describe("Player project settings", () => {
    it("defaults to an empty publisher and quick start on", () => {
        expect(readPlayerProjectSettings(undefined)).toEqual({ publisherId: "", allowQuickStart: true });
        expect(readPlayerProjectSettings({})).toEqual({ publisherId: "", allowQuickStart: true });
        expect(readPlayerProjectSettings({ player: { publisherId: " Mewbaka ", allowQuickStart: false } }))
            .toEqual({ publisherId: "Mewbaka", allowQuickStart: false });
    });

    it("keeps safe tile paths and drops unsafe ones", () => {
        expect(readPlayerProjectSettings({
            player: { tiles: { wide: "resources/player/wide.png", large: "../large.png" } },
        }).tiles).toEqual({ wide: "resources/player/wide.png" });
    });
});

describe("tile images", () => {
    it("accepts the formats the launcher can draw", () => {
        expect(playerTileExtension("resources/player/wide.PNG")).toBe("png");
        expect(playerTileExtension("resources/player/large.jpeg")).toBe("jpeg");
        expect(playerImageMediaType("resources/player/wide.webp")).toBe("image/webp");
        expect(playerTileExtension("resources/player/wide.svg")).toBeNull();
        expect(playerImageMediaType("resources/player/wide.svg")).toBeNull();
    });
});

describe("gameId", () => {
    it("uses the publisher setting, then the author line", () => {
        expect(derivePlayerGameId({
            publisherId: "studio-leaf",
            identifier: "my-game",
            author: "Someone Else",
            projectName: "My Game",
        })).toBe("@studio-leaf/my-game");
        expect(derivePlayerGameId({
            publisherId: "",
            identifier: "my-game",
            author: "Mewbaka",
            projectName: "My Game",
        })).toBe("@mewbaka/my-game");
    });

    it("says when a project names no publisher, whose game id then starts as every such game's does", () => {
        expect(derivePlayerPublisher({ publisherId: "", author: "Mewbaka" })).toBe("mewbaka");
        expect(derivePlayerPublisher({ publisherId: " ", author: "" })).toBe("");
        expect(derivePlayerGameId({ publisherId: "", identifier: "my-game", author: "", projectName: "" }))
            .toBe("@narraleaf/my-game");
    });

    it("slugs an identifier a variant overrode and transliterates a project name", () => {
        expect(derivePlayerGameId({
            publisherId: "mewbaka",
            identifier: "com.example.my-game",
            author: "Mewbaka",
            projectName: "My Game",
        })).toBe("@mewbaka/com-example-my-game");
        expect(derivePlayerGameId({
            publisherId: "mewbaka",
            identifier: undefined,
            author: "Mewbaka",
            projectName: "末班车",
        })).toBe("@mewbaka/mo-ban-che");
    });
});

describe("manifest", () => {
    it("states the author's quick-start choice and drops unsafe icons", () => {
        const manifest = buildPlayerManifest({
            gameId: "@mewbaka/my-game",
            title: "My Game",
            author: "Mewbaka",
            version: "1.0.0",
            allowQuickStart: false,
            icons: { tile: "favicon.png", wide: "../wide.png" },
            accentColor: "#40a8c4",
        });
        expect(manifest.capabilities.quickStart).toBe(false);
        expect(manifest.icons).toEqual({ tile: "favicon.png" });
        expect(manifest.accentColor).toBe("#40a8c4");
    });
});

describe("entry document", () => {
    it("swaps web.js for player.js", () => {
        const html = buildPlayerIndexHtml(
            '<script src="./web.js"></script><script defer src="./renderer.js"></script>',
        );
        expect(html).toContain('<script src="./player.js"></script>');
        expect(html).not.toContain("./web.js");
    });

    it("refuses a document it cannot recognize", () => {
        expect(() => buildPlayerIndexHtml("<html></html>")).toThrow(/web\.js/);
    });
});

describe("package paths", () => {
    it("rejects traversal and Windows device names", () => {
        expect(isSafePlayerPackagePath("assets/hello.txt")).toBe(true);
        expect(isSafePlayerPackagePath("../hello.txt")).toBe(false);
        expect(isSafePlayerPackagePath("assets/con.png")).toBe(false);
        expect(isSafePlayerPackagePath("C:/game/index.html")).toBe(false);
    });
});
