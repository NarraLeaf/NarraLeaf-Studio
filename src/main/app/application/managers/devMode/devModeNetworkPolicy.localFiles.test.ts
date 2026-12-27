import fs from "fs/promises";
import os from "os";
import path from "path";
import { pathToFileURL } from "url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

type BeforeRequest = (
    details: { webContentsId?: number; url: string; resourceType?: string },
    callback: (response: { cancel?: boolean }) => void,
) => void;

const hooks: { beforeRequest?: BeforeRequest; filter?: { urls: string[] } } = {};

const defaultSession = {
    webRequest: {
        onBeforeRequest: (filter: { urls: string[] }, handler: BeforeRequest) => {
            hooks.filter = filter;
            hooks.beforeRequest = handler;
        },
        onHeadersReceived: vi.fn(),
    },
};

vi.mock("electron", () => ({ session: { defaultSession } }));

const { devModeNetworkPolicy } = await import("./devModeNetworkPolicy");
const { devModeScriptDirectory, isLocalPathOpenToPreview, localFilePathOf } = await import("./previewLocalFiles");

const PREVIEW = 701;
const WORKSPACE = 702;

/** Whether the listener cancels a request from `asker`: a window's id, or "nobody" for one that names none. */
function refused(url: string, asker: number | "nobody" = PREVIEW): Promise<boolean> {
    const webContentsId = asker === "nobody" ? undefined : asker;
    return new Promise(resolve => {
        hooks.beforeRequest?.({ webContentsId, url, resourceType: "xhr" }, response => resolve(response.cancel === true));
    });
}

/**
 * A Dev Mode window's page is a `file:` document, which to Chromium makes every file on the
 * machine one it may load - and that page runs the game. A shipped game is served from its own
 * scheme and can name no local file, so a preview is held to the two it is made of: its own page,
 * and the folder its author's compiled scripts are written to.
 *
 * Driven through the real `onBeforeRequest` hook, against real directories: the answer depends on
 * where a path really is, and only a file system can say.
 */
describe("the local files a preview may load", () => {
    let root: string;
    let page: string;
    let project: string;
    let scripts: string;
    let outside: string;

    beforeAll(async () => {
        root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "nls-preview-files-")));
        page = path.join(root, "studio", "windows", "dev-mode", "index.html");
        project = path.join(root, "project");
        scripts = devModeScriptDirectory(project);
        outside = path.join(root, "elsewhere");
        await fs.mkdir(path.dirname(page), { recursive: true });
        await fs.mkdir(scripts, { recursive: true });
        await fs.mkdir(outside, { recursive: true });
        await fs.writeFile(page, "<!doctype html>");
        await fs.writeFile(path.join(scripts, "layer.js"), "export default 1;");
        await fs.writeFile(path.join(project, "game.nlproj"), "{}");
        await fs.writeFile(path.join(outside, "notes.txt"), "the author's own");
        // A junction on Windows, where a directory symlink needs elevation; `realpath` sees
        // through both the same way.
        await fs.symlink(outside, path.join(scripts, "linked"), process.platform === "win32" ? "junction" : "dir");

        devModeNetworkPolicy.apply(PREVIEW, {
            allowHttp: false,
            localFiles: { files: [page], directories: [scripts] },
        });
        devModeNetworkPolicy.confine(WORKSPACE);
    });

    afterAll(async () => {
        devModeNetworkPolicy.release(PREVIEW);
        devModeNetworkPolicy.releaseConfined(WORKSPACE);
        await fs.rm(root, { recursive: true, force: true });
    });

    const urlOf = (file: string) => pathToFileURL(file).toString();

    it("has local files in the listener's filter, or none of this would ever be asked", () => {
        expect(hooks.filter?.urls).toContain("file:///*");
    });

    it("loads its own page and its author's compiled scripts", async () => {
        expect(await refused(urlOf(page))).toBe(false);
        expect(await refused(urlOf(path.join(scripts, "layer.js")))).toBe(false);
        // The cache-busting query a reload adds is not part of the path.
        expect(await refused(`${urlOf(path.join(scripts, "layer.js"))}?v=1797980928619`)).toBe(false);
        // A script not written yet is judged on where it would be.
        expect(await refused(urlOf(path.join(scripts, "next.js")))).toBe(false);
    });

    it("loads no other local file: not the project's, not the author's", async () => {
        expect(await refused(urlOf(path.join(project, "game.nlproj")))).toBe(true);
        expect(await refused(urlOf(path.join(outside, "notes.txt")))).toBe(true);
        expect(await refused(urlOf(path.join(path.dirname(page), "other.html")))).toBe(true);
        expect(await refused(urlOf(scripts))).toBe(true);
    });

    it("is not talked out of it by how an address is spelled", async () => {
        const base = urlOf(scripts);
        // Dot segments, plain and escaped: resolved before the path is judged.
        expect(await refused(`${base}/../../../game.nlproj`)).toBe(true);
        expect(await refused(`${base}/%2e%2e/%2e%2e/%2e%2e/game.nlproj`)).toBe(true);
        // A separator hidden in an escape reads as one path here and another to the loader.
        expect(await refused(`${base}/..%2f..%2f..%2fgame.nlproj`)).toBe(true);
        // A backslash separates only on Windows. Elsewhere it is a character in a name, and this is
        // an oddly named file directly in the scripts folder.
        const backslashes = `${base}/..%5c..%5c..%5cgame.nlproj`;
        if (process.platform === "win32") {
            expect(await refused(backslashes)).toBe(true);
        } else {
            expect(path.dirname(localFilePathOf(backslashes)!)).toBe(scripts);
        }
        // An address with a host is a network path, which is inside nothing a preview loads.
        expect(await refused(`file://127.0.0.1/${scripts.replace(/\\/g, "/").replace(":", "$")}/layer.js`)).toBe(true);
        expect(await refused("file:")).toBe(true);
    });

    it("does not follow a link out of the scripts folder", async () => {
        // Spelled inside the folder, and really somewhere else.
        expect(await refused(urlOf(path.join(scripts, "linked", "notes.txt")))).toBe(true);
    });

    it("leaves every other window's local files alone", async () => {
        for (const file of [page, path.join(outside, "notes.txt"), path.join(project, "game.nlproj")]) {
            expect(await refused(urlOf(file), WORKSPACE)).toBe(false);
            expect(await refused(urlOf(file), 999)).toBe(false);
            expect(await refused(urlOf(file), "nobody")).toBe(false);
        }
    });

    it("still decides remote addresses as before", async () => {
        expect(await refused("https://example.com/a.png")).toBe(true);
        expect(await refused("https://example.com/a.png", 999)).toBe(false);
    });
});

describe("reading a local address", () => {
    it("names the path, and nothing for an address that is not a local file's", () => {
        const file = path.resolve("some", "where", "a b.js");
        expect(localFilePathOf(pathToFileURL(file).toString())).toBe(file);
        expect(localFilePathOf("https://example.com/a.js")).toBeNull();
        expect(localFilePathOf("app://fs/abc")).toBeNull();
        expect(localFilePathOf("not an address")).toBeNull();
    });

    it("folds case where the file system does, and only there", () => {
        const scope = { files: [path.resolve("Studio", "index.html")], directories: [path.resolve("Game", "scripts")] };
        const shouted = path.resolve("GAME", "SCRIPTS", "layer.js");
        expect(isLocalPathOpenToPreview(shouted, scope, true)).toBe(true);
        expect(isLocalPathOpenToPreview(shouted, scope, false)).toBe(false);
        // Inside means below, not beside a folder whose name merely starts the same way.
        expect(isLocalPathOpenToPreview(path.resolve("Game", "scripts-old", "layer.js"), scope, true)).toBe(false);
    });
});
