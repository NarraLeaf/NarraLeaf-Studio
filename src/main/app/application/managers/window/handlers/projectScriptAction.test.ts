import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { openPath, showItemInFolder } = vi.hoisted(() => ({
    openPath: vi.fn(async (_target: string) => ""),
    showItemInFolder: vi.fn((_target: string) => undefined),
}));

// The shell is the sink these tests are about. What reaches `openPath` is what the desktop is asked
// to open - and it runs a file, and on macOS a folder that is an application. What reaches
// `showItemInFolder` is only ever selected.
vi.mock("electron", () => ({ shell: { openPath, showItemInFolder } }));

const { ProjectOpenScriptHandler } = await import("./projectScriptAction");

type AppWindowLike = Parameters<InstanceType<typeof ProjectOpenScriptHandler>["handle"]>[0];

/**
 * "Show the scripts folder" hands `<project>/scripts` to the desktop.
 *
 * The name is inside the project, so what is at that name is the project's to choose: a folder, a
 * link to anywhere, or - on macOS, where an application is a folder - something that starts when it
 * is opened. A project somebody was sent could therefore have one click on the scripts row launch
 * what it carried. These drive the handler against a real project folder.
 */

let root = "";
let project = "";
let scripts = "";

/** A link to a folder: a junction on Windows, where linking a directory needs no privilege. */
const linkFolder = (target: string, link: string): Promise<void> => fs.symlink(target, link, "junction");

/**
 * Run as if the host were this platform. How a folder may be shown differs by it, and each rule has
 * to hold on whichever machine runs these.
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

const workspace = (): AppWindowLike => ({ getProps: () => ({ projectPath: project }) }) as unknown as AppWindowLike;
const show = (target?: "reveal" | "system") =>
    new ProjectOpenScriptHandler().handle(workspace(), { projectPath: project, ...(target ? { target } : {}) } as never);

beforeEach(async () => {
    // Resolved, because a folder is opened as where it really is and a temporary directory is often
    // reached through a link of its own.
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "nls-open-scripts-")));
    project = path.join(root, "project");
    scripts = path.join(project, "scripts");
    await fs.mkdir(project);
    openPath.mockClear();
    showItemInFolder.mockClear();
});

afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
});

describe("showing the scripts folder where opening a folder starts nothing", () => {
    asPlatform(process.platform === "darwin" ? "linux" : process.platform);

    it.each([undefined, "reveal", "system"] as const)("opens the folder (%s)", async (target) => {
        await fs.mkdir(scripts);

        expect(await show(target)).toMatchObject({ success: true });
        expect(openPath.mock.calls).toEqual([[scripts]]);
    });

    it.each([undefined, "reveal", "system"] as const)("opens nothing when a link sits at the folder's name (%s)", async (target) => {
        const elsewhere = path.join(root, "elsewhere");
        await fs.mkdir(elsewhere);
        await linkFolder(elsewhere, scripts);

        expect(await show(target)).toMatchObject({ success: false });
        expect(openPath).not.toHaveBeenCalled();
        expect(showItemInFolder).not.toHaveBeenCalled();
    });

    it("opens nothing when a file sits at the folder's name", async () => {
        await fs.writeFile(scripts, "#!/bin/sh\n", "utf-8");

        expect(await show()).toMatchObject({ success: false });
        expect(openPath).not.toHaveBeenCalled();
        expect(showItemInFolder).not.toHaveBeenCalled();
    });
});

describe("showing the scripts folder on macOS, where a folder can be an application", () => {
    asPlatform("darwin");

    it.each([undefined, "reveal", "system"] as const)("selects the folder rather than opening it (%s)", async (target) => {
        await fs.mkdir(scripts);

        expect(await show(target)).toMatchObject({ success: true });
        expect(openPath).not.toHaveBeenCalled();
        expect(showItemInFolder.mock.calls).toEqual([[scripts]]);
    });

    it("never opens a link to an application the project carries", async () => {
        const bundle = path.join(project, "assets", "Payload.app");
        await fs.mkdir(path.join(bundle, "Contents", "MacOS"), { recursive: true });
        await linkFolder(bundle, scripts);

        expect(await show()).toMatchObject({ success: true });
        expect(openPath).not.toHaveBeenCalled();
        expect(showItemInFolder.mock.calls).toEqual([[scripts]]);
    });
});
