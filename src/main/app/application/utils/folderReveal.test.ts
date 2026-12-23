import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { planFolderReveal } from "./folderReveal";

/**
 * What the desktop is asked to do with a folder a project had a say in, per platform.
 *
 * The callers' own reveals are driven where they live (`trustedBuildOutput.test.ts`,
 * `projectScriptAction.test.ts`); these are the rule by itself, against a real directory tree, with
 * the platform named so that every platform's answer is checked on whichever machine runs them.
 */

let root = "";
let outputDir = "";

/** A link to a folder: a junction on Windows, where linking a directory needs no privilege. */
const linkFolder = (target: string, link: string): Promise<void> => fs.symlink(target, link, "junction");

beforeEach(async () => {
    // Resolved, because a folder is opened as where it really is and a temporary directory is often
    // reached through a link of its own.
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "nls-folder-reveal-")));
    outputDir = path.join(root, "dist");
    await fs.mkdir(outputDir);
});

afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
});

const PLATFORMS: NodeJS.Platform[] = ["win32", "linux", "darwin"];
const OPENING: NodeJS.Platform[] = ["win32", "linux"];

describe("showing a folder that holds something the caller knows of", () => {
    it.each(PLATFORMS)("selects it in the folder on %s", async (platform) => {
        const installer = path.join(outputDir, "game-setup.exe");
        await fs.writeFile(installer, "installer", "utf-8");

        expect(await planFolderReveal(outputDir, platform, [installer])).toEqual({ how: "select", path: installer });
    });

    it.each(PLATFORMS)("selects the folder's own entry for something further down, on %s", async (platform) => {
        // A laid-out macOS app sits a folder down, and a DLC two: it is still the output folder
        // that should open, on the entry that holds what was built.
        const bundle = path.join(outputDir, "mac-arm64", "Game.app");
        await fs.mkdir(bundle, { recursive: true });

        expect(await planFolderReveal(outputDir, platform, [bundle]))
            .toEqual({ how: "select", path: path.join(outputDir, "mac-arm64") });
    });

    it("passes over what has gone, and what was never in the folder", async () => {
        const gone = path.join(outputDir, "gone.zip");
        const outside = path.join(root, "elsewhere", "game.zip");
        const sibling = path.join(root, "dist-old", "game.zip");
        const kept = path.join(outputDir, "..checksums");
        await fs.mkdir(path.dirname(outside));
        await fs.mkdir(path.dirname(sibling));
        await fs.writeFile(outside, "zip", "utf-8");
        await fs.writeFile(sibling, "zip", "utf-8");
        await fs.writeFile(kept, "sums", "utf-8");

        expect(await planFolderReveal(outputDir, "linux", [gone, outside, sibling, outputDir, "", kept]))
            .toEqual({ how: "select", path: kept });
    });
});

describe("showing a folder with nothing in it to select", () => {
    it.each(OPENING)("opens a plain folder on %s", async (platform) => {
        expect(await planFolderReveal(outputDir, platform)).toEqual({ how: "open", path: outputDir });
        // Something that is gone leaves the folder as all there is to show.
        expect(await planFolderReveal(outputDir, platform, [path.join(outputDir, "gone.zip")]))
            .toEqual({ how: "open", path: outputDir });
    });

    it.each(OPENING)("opens nothing for a link at the folder's name on %s", async (platform) => {
        const linked = path.join(root, "linked");
        await linkFolder(outputDir, linked);

        expect(await planFolderReveal(linked, platform)).toBeNull();
    });

    it.each(OPENING)("opens the folder where it really is on %s", async (platform) => {
        const shortcut = path.join(root, "shortcut");
        await linkFolder(root, shortcut);

        expect(await planFolderReveal(path.join(shortcut, "dist"), platform)).toEqual({ how: "open", path: outputDir });
    });

    it("never opens a folder on macOS, where it may be an application: it is selected in its parent", async () => {
        const bundle = path.join(root, "Payload.app");
        const linked = path.join(root, "linked");
        await fs.mkdir(path.join(bundle, "Contents", "MacOS"), { recursive: true });
        await linkFolder(bundle, linked);

        expect(await planFolderReveal(bundle, "darwin")).toEqual({ how: "select", path: bundle });
        expect(await planFolderReveal(linked, "darwin")).toEqual({ how: "select", path: linked });
        expect(await planFolderReveal(outputDir, "darwin")).toEqual({ how: "select", path: outputDir });
    });

    it.each(PLATFORMS)("shows nothing for a file, or for a folder that is not there, on %s", async (platform) => {
        const file = path.join(root, "run-me.cmd");
        await fs.writeFile(file, "calc.exe", "utf-8");

        expect(await planFolderReveal(file, platform)).toBeNull();
        expect(await planFolderReveal(path.join(root, "missing"), platform)).toBeNull();
        // Not even selected: something listed "inside" a file is inside nothing.
        expect(await planFolderReveal(file, platform, [path.join(file, "game.zip")])).toBeNull();
    });
});
