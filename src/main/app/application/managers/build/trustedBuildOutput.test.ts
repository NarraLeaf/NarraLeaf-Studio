import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameBuildStateSnapshot } from "@shared/types/gameBuild";
import { GameBuildManager } from "./GameBuildManager";
import { lastRunRecordPath } from "./lastRunRecord";
import { TrustedBuildOutputs, trustedBuildOutputsPath } from "./trustedBuildOutput";

const { openPath, showItemInFolder } = vi.hoisted(() => ({
    openPath: vi.fn(async (_target: string) => ""),
    showItemInFolder: vi.fn((_target: string) => undefined),
}));

// The shell is the sink these tests are about. What reaches `openPath` is what the desktop is asked
// to open, and a file handed to it is run with whatever its extension is associated with - as is, on
// macOS, a folder that is an application. What reaches `showItemInFolder` is only ever selected.
vi.mock("electron", () => ({ shell: { openPath, showItemInFolder }, safeStorage: {}, app: {}, utilityProcess: {} }));

vi.mock("../../utils/workspaceConsole", () => ({
    emitWorkspaceConsoleLog: () => undefined,
}));

let root = "";
let projectPath = "";
let userDataDir = "";

beforeEach(async () => {
    // Resolved, because a folder is opened as where it really is and a temporary directory is often
    // reached through a link of its own.
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "nls-trusted-output-")));
    projectPath = path.join(root, "project");
    userDataDir = path.join(root, "userData");
    await fs.mkdir(projectPath, { recursive: true });
    openPath.mockClear();
    showItemInFolder.mockClear();
});

afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
});

describe("the record of where a project's last build wrote", () => {
    it("has nothing to answer for a project it never saw built", async () => {
        const outputs = new TrustedBuildOutputs(() => userDataDir);

        expect(await outputs.recall(projectPath)).toBeNull();
    });

    it("answers with what the pipeline told it, under any spelling of the project's path", async () => {
        const outputs = new TrustedBuildOutputs(() => userDataDir);
        const output = { outputDir: path.join(root, "out"), artifacts: [path.join(root, "out", "game.zip")] };

        await outputs.remember(projectPath, output);

        expect(await outputs.recall(projectPath + path.sep)).toEqual(output);
    });

    it("is kept in Studio's own data, not in the project", async () => {
        const outputs = new TrustedBuildOutputs(() => userDataDir);

        await outputs.remember(projectPath, { outputDir: path.join(root, "out"), artifacts: [] });

        expect(trustedBuildOutputsPath(userDataDir).startsWith(path.join(userDataDir, "authorization"))).toBe(true);
        await expect(fs.access(trustedBuildOutputsPath(userDataDir))).resolves.toBeUndefined();
        expect(await fs.readdir(projectPath)).toEqual([]);
    });

    it("outlives the process that wrote it, and keeps the other projects' rows when one changes", async () => {
        const other = path.join(root, "other");
        const first = new TrustedBuildOutputs(() => userDataDir);
        await first.remember(projectPath, { outputDir: path.join(root, "out"), artifacts: [] });
        await first.remember(other, { outputDir: path.join(root, "other-out"), artifacts: [] });

        const second = new TrustedBuildOutputs(() => userDataDir);
        await second.remember(other, { outputDir: null, artifacts: [] });

        const third = new TrustedBuildOutputs(() => userDataDir);
        expect(await third.recall(projectPath)).toEqual({ outputDir: path.join(root, "out"), artifacts: [] });
        expect(await third.recall(other)).toEqual({ outputDir: null, artifacts: [] });
    });

    it("reads a file it cannot make sense of as no build at all", async () => {
        const file = trustedBuildOutputsPath(userDataDir);
        await fs.mkdir(path.dirname(file), { recursive: true });
        for (const content of ["", "{", "null", "[]", JSON.stringify({ projects: { [projectPath]: { artifacts: "x" } } })]) {
            await fs.writeFile(file, content, "utf-8");
            expect(await new TrustedBuildOutputs(() => userDataDir).recall(projectPath)).toBeNull();
        }
    });

    it("still answers within the process when there is no data directory to write to", async () => {
        const outputs = new TrustedBuildOutputs(() => {
            throw new Error("no data directory");
        });
        const output = { outputDir: path.join(root, "out"), artifacts: [] };

        await outputs.remember(projectPath, output);

        expect(await outputs.recall(projectPath)).toEqual(output);
    });
});

/**
 * "Show the output folder" hands a path to the desktop, which opens a folder and *runs* a file.
 *
 * The path used to be read out of `.nlstudio/build/last-run.json`, which the project's own window
 * may write and which a file arriving from a server can replace. So whoever could write that file
 * chose what one click on the button ran. These drive the manager's own reveal against a real
 * directory tree: the folder must be the one this process's pipeline recorded, and it must be a
 * folder when it is opened.
 */
describe("showing the last build's output folder", () => {
    type Plumbing = {
        finishSession(session: unknown, snapshot: GameBuildStateSnapshot): Promise<void>;
        failSession(session: unknown, message: string): void;
        revealLastOutput(projectPath: string): Promise<boolean>;
    };
    const makeManager = () => new GameBuildManager({
        logger: { error: () => undefined, warn: () => undefined },
        getUserDataDir: () => userDataDir,
        getCommandLineBuild: () => false,
        getCommandLineCheck: () => false,
        globalState: { get: () => "en" },
    } as unknown as ConstructorParameters<typeof GameBuildManager>[0]) as unknown as Plumbing;
    const makeSession = () => ({
        id: "run",
        projectPath,
        snapshot: { status: "packaging", progress: null, startedAt: 1, platforms: ["windows"] },
        worker: null,
        abandonWeatherBake: null,
        cancelled: false,
        kind: "build",
        appTagName: "Release",
        assetReport: null,
        assetCompression: null,
        codecScratch: [] as string[],
    });
    const finished = (outputDir: string, artifacts: string[] = []): GameBuildStateSnapshot => ({
        status: "done",
        progress: null,
        startedAt: 1,
        finishedAt: 2,
        platforms: ["windows"],
        artifacts,
        outputDir,
    });
    /** The record beside the project, written the way anything with the project folder can write it. */
    const forgeProjectRecord = async (outputDir: string, artifacts: string[] = []): Promise<void> => {
        const target = lastRunRecordPath(projectPath);
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, JSON.stringify({
            kind: "build",
            appTagName: "Release",
            cancelled: false,
            state: finished(outputDir, artifacts),
        }), "utf-8");
    };

    /**
     * Run as if the host were this platform. How a folder may be shown differs by it, and each rule
     * has to hold on whichever machine runs these.
     */
    const asPlatform = (platform: NodeJS.Platform): void => {
        const host = process.platform;
        beforeEach(() => {
            Object.defineProperty(process, "platform", { value: platform });
        });
        afterEach(() => {
            Object.defineProperty(process, "platform", { value: host });
        });
    };
    /** A link to a folder: a junction on Windows, where linking a directory needs no privilege. */
    const linkFolder = (target: string, link: string): Promise<void> => fs.symlink(target, link, "junction");

    describe("where opening a folder starts nothing", () => {
        asPlatform(process.platform === "darwin" ? "linux" : process.platform);

        it("opens nothing on the word of a record inside the project", async () => {
            const planted = path.join(projectPath, "assets", "run-me.cmd");
            await fs.mkdir(path.dirname(planted), { recursive: true });
            await fs.writeFile(planted, "calc.exe", "utf-8");
            await forgeProjectRecord(planted);

            expect(await makeManager().revealLastOutput(projectPath)).toBe(false);
            expect(openPath).not.toHaveBeenCalled();
            expect(showItemInFolder).not.toHaveBeenCalled();
        });

        it("opens the folder its own pipeline recorded, whatever the project's record says afterwards", async () => {
            const outputDir = path.join(root, "dist");
            const elsewhere = path.join(root, "elsewhere");
            await fs.mkdir(outputDir);
            await fs.mkdir(elsewhere);
            const manager = makeManager();
            await manager.finishSession(makeSession(), finished(outputDir));
            await forgeProjectRecord(elsewhere);

            expect(await manager.revealLastOutput(projectPath)).toBe(true);
            expect(openPath.mock.calls).toEqual([[outputDir]]);
        });

        it("opens nothing when the recorded output is no longer a folder", async () => {
            const outputDir = path.join(root, "dist");
            await fs.mkdir(outputDir);
            const manager = makeManager();
            await manager.finishSession(makeSession(), finished(outputDir));
            await fs.rmdir(outputDir);
            await fs.writeFile(outputDir, "calc.exe", "utf-8");

            expect(await manager.revealLastOutput(projectPath)).toBe(false);
            expect(openPath).not.toHaveBeenCalled();
            expect(showItemInFolder).not.toHaveBeenCalled();
        });

        it("opens nothing when a link has taken the recorded folder's place", async () => {
            // The build wrote into a folder inside the project; what is at that name now is a link
            // to somewhere the build never wrote, and `stat` calls a link to a folder a folder.
            const outputDir = path.join(projectPath, "dist");
            const elsewhere = path.join(root, "elsewhere");
            await fs.mkdir(outputDir);
            await fs.mkdir(elsewhere);
            const manager = makeManager();
            await manager.finishSession(makeSession(), finished(outputDir));
            await fs.rmdir(outputDir);
            await linkFolder(elsewhere, outputDir);

            expect(await manager.revealLastOutput(projectPath)).toBe(false);
            expect(openPath).not.toHaveBeenCalled();
            expect(showItemInFolder).not.toHaveBeenCalled();
        });

        it("opens the folder as where it really is when the way to it goes through a link", async () => {
            const real = path.join(root, "volume");
            const through = path.join(root, "shortcut");
            await fs.mkdir(path.join(real, "dist"), { recursive: true });
            await linkFolder(real, through);
            const manager = makeManager();
            await manager.finishSession(makeSession(), finished(path.join(through, "dist")));

            expect(await manager.revealLastOutput(projectPath)).toBe(true);
            expect(openPath.mock.calls).toEqual([[path.join(real, "dist")]]);
        });

        it("shows what the build produced selected in the folder, and opens nothing", async () => {
            const outputDir = path.join(root, "dist");
            const installer = path.join(outputDir, "game-setup.exe");
            await fs.mkdir(outputDir);
            await fs.writeFile(installer, "installer", "utf-8");
            const manager = makeManager();
            await manager.finishSession(makeSession(), finished(outputDir, [installer]));

            expect(await manager.revealLastOutput(projectPath)).toBe(true);
            expect(showItemInFolder.mock.calls).toEqual([[installer]]);
            expect(openPath).not.toHaveBeenCalled();
        });

        it("still knows the folder after Studio restarts", async () => {
            const outputDir = path.join(root, "dist");
            await fs.mkdir(outputDir);
            await makeManager().finishSession(makeSession(), finished(outputDir));

            expect(await makeManager().revealLastOutput(projectPath)).toBe(true);
            expect(openPath.mock.calls).toEqual([[outputDir]]);
        });

        it("has no folder to show once a later run has failed", async () => {
            const outputDir = path.join(root, "dist");
            await fs.mkdir(outputDir);
            const manager = makeManager();
            await manager.finishSession(makeSession(), finished(outputDir));

            manager.failSession(makeSession(), "packaging failed");

            expect(await manager.revealLastOutput(projectPath)).toBe(false);
            expect(openPath).not.toHaveBeenCalled();
            expect(showItemInFolder).not.toHaveBeenCalled();
        });
    });

    /**
     * An application bundle is a folder, and opening one starts it. A project that carries a bundle
     * and points its build at it would otherwise have it launched when the build finished.
     */
    describe("on macOS, where a folder can be an application", () => {
        asPlatform("darwin");

        it("never opens an application bundle the build was pointed at", async () => {
            const bundle = path.join(projectPath, "Payload.app");
            await fs.mkdir(path.join(bundle, "Contents", "MacOS"), { recursive: true });
            const manager = makeManager();
            await manager.finishSession(makeSession(), finished(bundle));

            expect(await manager.revealLastOutput(projectPath)).toBe(true);
            expect(openPath).not.toHaveBeenCalled();
            expect(showItemInFolder.mock.calls).toEqual([[bundle]]);
        });

        it("never opens a link to one either", async () => {
            const bundle = path.join(projectPath, "assets", "Payload.app");
            const outputDir = path.join(projectPath, "dist");
            await fs.mkdir(bundle, { recursive: true });
            await linkFolder(bundle, outputDir);
            const manager = makeManager();
            await manager.finishSession(makeSession(), finished(outputDir));

            expect(await manager.revealLastOutput(projectPath)).toBe(true);
            expect(openPath).not.toHaveBeenCalled();
            expect(showItemInFolder.mock.calls).toEqual([[outputDir]]);
        });

        it("shows a plain folder selected rather than opening it", async () => {
            const outputDir = path.join(root, "dist");
            await fs.mkdir(outputDir);
            const manager = makeManager();
            await manager.finishSession(makeSession(), finished(outputDir));

            expect(await manager.revealLastOutput(projectPath)).toBe(true);
            expect(openPath).not.toHaveBeenCalled();
            expect(showItemInFolder.mock.calls).toEqual([[outputDir]]);
        });

        it("shows what the build produced selected in the folder", async () => {
            const outputDir = path.join(root, "dist");
            const image = path.join(outputDir, "Game.dmg");
            await fs.mkdir(outputDir);
            await fs.writeFile(image, "disk image", "utf-8");
            const manager = makeManager();
            await manager.finishSession(makeSession(), finished(outputDir, [image]));

            expect(await manager.revealLastOutput(projectPath)).toBe(true);
            expect(openPath).not.toHaveBeenCalled();
            expect(showItemInFolder.mock.calls).toEqual([[image]]);
        });
    });
});
