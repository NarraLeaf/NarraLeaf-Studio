import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import {
    androidProjectExportDirName,
    gameBuildArtifactBaseName,
} from "@shared/types/gameBuild";
import { APP_TAG_ID_RELEASE, type ProjectAppTag } from "@shared/types/appTag";
import type { ProjectConfigData } from "@shared/utils/nlproj";
import {
    collectAndroidProjectOutputFindings,
    resolveAndroidProjectOutputLayout,
    resolveArtifactBaseName,
    resolveBuildOutputDirectory,
    resolveDeclaredVersion,
    type AndroidProjectOutputLayout,
} from "./androidProjectOutput";

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nl-android-output-"));
    tempDirs.push(dir);
    return dir;
}

afterEach(async () => {
    while (tempDirs.length > 0) {
        await fs.rm(tempDirs.pop() as string, { recursive: true, force: true });
    }
});

const release: ProjectAppTag = { id: APP_TAG_ID_RELEASE, name: "Release", overrides: {} };

function project(name: string | undefined, version: string | undefined): ProjectConfigData {
    return { name, metadata: { version } } as unknown as ProjectConfigData;
}

describe("build output layout", () => {
    it("resolves the default and an explicitly chosen output directory the same way", async () => {
        const root = await tempDir();
        const projectPath = path.join(root, "project");
        expect(resolveBuildOutputDirectory(projectPath, undefined))
            .toBe(path.join(path.resolve(projectPath), "dist"));
        expect(resolveBuildOutputDirectory(projectPath, "   "))
            .toBe(path.join(path.resolve(projectPath), "dist"));
        const chosen = path.join(root, "exports");
        expect(resolveBuildOutputDirectory(projectPath, "  " + chosen + "  "))
            .toBe(chosen);
    });

    it("names the folder from the project and variant, not a display-name override", async () => {
        const root = await tempDir();
        const projectPath = path.join(root, "project");
        const config = project(" 星 & 名 ", "1.2.3");
        const demo: ProjectAppTag = {
            id: "demo",
            name: "试玩版",
            overrides: { displayName: "商店显示名", version: "2.3.4" },
        };

        expect(resolveArtifactBaseName(config, projectPath, release))
            .toBe(gameBuildArtifactBaseName("星 & 名", null));
        expect(resolveDeclaredVersion(config, release)).toBe("1.2.3");

        const layout = resolveAndroidProjectOutputLayout({
            projectConfig: config,
            projectPath,
            requestedOutputDir: root,
            variant: demo,
        });
        const expectedName = androidProjectExportDirName(
            gameBuildArtifactBaseName("星 & 名", "试玩版"),
            "2.3.4",
        );
        expect(layout.outputName).toBe(expectedName);
        expect(layout.outputName).not.toContain("商店显示名");
        expect(layout.destination).toBe(path.join(root, expectedName));
    });

    it("falls back to the project folder name and version 0.0.0", async () => {
        const root = await tempDir();
        const projectPath = path.join(root, "我的项目");
        const layout = resolveAndroidProjectOutputLayout({
            projectConfig: null,
            projectPath,
            requestedOutputDir: undefined,
            variant: release,
        });
        expect(layout.outputDir).toBe(path.join(projectPath, "dist"));
        expect(layout.outputName).toBe(androidProjectExportDirName(
            gameBuildArtifactBaseName("我的项目", null),
            "0.0.0",
        ));
    });
});

describe("Android project destination findings", () => {
    async function layoutIn(root: string): Promise<AndroidProjectOutputLayout> {
        const outputName = "Game-1.0.0-android-project";
        const outputDir = path.join(root, "out");
        return { outputDir, outputName, destination: path.join(outputDir, outputName) };
    }

    it("reports nothing for an absent destination", async () => {
        const layout = await layoutIn(await tempDir());
        await expect(collectAndroidProjectOutputFindings(layout)).resolves.toEqual([]);
    });

    it("blocks an existing empty folder without touching it", async () => {
        const layout = await layoutIn(await tempDir());
        await fs.mkdir(layout.destination, { recursive: true });
        await expect(collectAndroidProjectOutputFindings(layout)).resolves.toEqual([{
            code: "android-project-output-exists",
            severity: "error",
            section: "output",
            detail: { outputDir: layout.destination },
        }]);
        expect((await fs.readdir(layout.destination))).toEqual([]);
    });

    it("blocks a file occupying the destination name", async () => {
        const layout = await layoutIn(await tempDir());
        await fs.mkdir(layout.outputDir, { recursive: true });
        await fs.writeFile(layout.destination, "keep me", "utf8");
        const findings = await collectAndroidProjectOutputFindings(layout);
        expect(findings).toEqual([expect.objectContaining({ code: "android-project-output-exists", severity: "error" })]);
        expect(await fs.readFile(layout.destination, "utf8")).toBe("keep me");
    });

    it("blocks a dangling symlink where the platform allows creating one", async () => {
        const layout = await layoutIn(await tempDir());
        await fs.mkdir(layout.outputDir, { recursive: true });
        try {
            await fs.symlink(path.join(layout.outputDir, "missing-target"), layout.destination);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "EPERM"
                || (error as NodeJS.ErrnoException).code === "EACCES") return;
            throw error;
        }
        await expect(collectAndroidProjectOutputFindings(layout)).resolves.toEqual([
            expect.objectContaining({ code: "android-project-output-exists" }),
        ]);
    });

    it("blocks when the destination cannot be inspected instead of calling it free", async () => {
        const root = await tempDir();
        const blocked = path.join(root, "not-a-folder");
        await fs.writeFile(blocked, "file", "utf8");
        const layout: AndroidProjectOutputLayout = {
            outputDir: blocked,
            outputName: "Game-1.0.0-android-project",
            destination: path.join(blocked, "Game-1.0.0-android-project"),
        };
        await expect(collectAndroidProjectOutputFindings(layout)).resolves.toEqual([{
            code: "output-not-writable",
            severity: "error",
            section: "output",
            detail: { outputDir: layout.destination },
        }]);
    });
});
