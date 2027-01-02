import fs from "fs/promises";
import { createHash } from "crypto";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import {
    ANDROID_PROJECT_ICON_SLOTS,
    androidLaunchColor,
    encodeAndroidStringResource,
    generateAppBuildGradle,
    generateGradleProperties,
    writeAndroidProject,
    type WriteAndroidProjectInput,
} from "./generateAndroidProject";

const templateDir = path.resolve(__dirname, "../../../../resources/android-project");
const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nl-android-project-"));
    tempDirs.push(dir);
    return dir;
}

afterEach(async () => {
    while (tempDirs.length > 0)
        await fs.rm(tempDirs.pop() as string, { recursive: true, force: true });
});

async function fixture(): Promise<{ root: string; input: WriteAndroidProjectInput }> {
    const root = await tempDir();
    const sourceDir = path.join(root, "site");
    await fs.mkdir(path.join(sourceDir, "assets"), { recursive: true });
    await fs.mkdir(path.join(sourceDir, "素材"), { recursive: true });
    await fs.writeFile(path.join(sourceDir, "index.html"), "web index", "utf8");
    await fs.writeFile(path.join(sourceDir, "assets", "game.js"), "console.log('game')", "utf8");
    await fs.writeFile(path.join(sourceDir, "素材", "中文 名.txt"), "保持原样", "utf8");
    const iconDir = path.join(root, "icons");
    await fs.mkdir(iconDir, { recursive: true });
    const iconPngBySlot: Record<string, string> = {};
    for (const [index, slot] of ANDROID_PROJECT_ICON_SLOTS.entries()) {
        const file = path.join(iconDir, slot.slot.replace("/", "-"));
        await fs.writeFile(file, Buffer.from([0x89, 0x50, 0x4e, 0x47, index]));
        iconPngBySlot[slot.slot] = file;
    }
    return {
        root,
        input: {
            templateDir,
            sourceDir,
            outputDir: path.join(root, "dist"),
            outputName: "我的游戏-1.2.3-android-project",
            applicationId: "com.example.story",
            productName: "星 & <物语> '二'",
            versionName: "1.2.3",
            versionCode: 1002003,
            orientation: "landscape",
            backgroundColor: "#123456",
            indexHtmlOverride: "<!doctype html><title>mobile</title>",
            iconPngBySlot,
        },
    };
}

describe("Android project export", () => {
    it("writes a complete project from the staged official Studio-Shell source", async () => {
        const { input } = await fixture();
        const result = await writeAndroidProject(input);
        const out = result.outputPath;
        for (const relative of [
            "gradlew",
            "gradlew.bat",
            "gradle/wrapper/gradle-wrapper.jar",
            "gradle/wrapper/gradle-wrapper.properties",
            "settings.gradle.kts",
            "build.gradle.kts",
            "gradle.properties",
            "app/build.gradle.kts",
            "app/src/main/AndroidManifest.xml",
            "app/src/main/kotlin/com/narraleaf/shell/MainActivity.kt",
            "app/src/main/kotlin/com/narraleaf/shell/WwwServer.kt",
        ]) {
            await expect(fs.access(path.join(out, relative))).resolves.toBeUndefined();
        }
        const mainActivity = await fs.readFile(
            path.join(out, "app/src/main/kotlin/com/narraleaf/shell/MainActivity.kt"),
            "utf8",
        );
        expect(mainActivity).toContain("private fun disableBackKey()");
        expect(mainActivity).not.toContain("finish()");
        const gradle = await fs.readFile(path.join(out, "app/build.gradle.kts"), "utf8");
        expect(gradle).toContain('applicationId = "com.example.story"');
        expect(gradle).toContain("versionCode = 1002003");
        expect(gradle).toContain('versionName = "1.2.3"');
        expect(gradle).not.toContain("com.narraleaf.shell.placeholder");
        expect(gradle).not.toContain('versionName = "0.0.0"');
        expect(gradle).toContain('rootProject.file("keystore.properties")');
        expect(gradle).toContain('getByName("release")');
        const props = await fs.readFile(path.join(out, "gradle.properties"), "utf8");
        expect(props).toContain("android.overridePathCheck=true");
        expect(props).not.toContain("nl.applicationId");
        const manifest = await fs.readFile(
            path.join(out, "app/src/main/AndroidManifest.xml"),
            "utf8",
        );
        expect(manifest).toContain('android:label="@string/app_name"');
        expect(manifest).not.toContain('android:label="NarraLeaf Shell"');
        const strings = await fs.readFile(
            path.join(out, "app/src/main/res/values/strings.xml"),
            "utf8",
        );
        expect(strings).toContain('formatted="false"');
        expect(strings).toContain("\"星 &amp; &lt;物语&gt; \\'二\\'\"");
        const readme = await fs.readFile(path.join(out, "README.md"), "utf8");
        expect(readme).toContain("星 & <物语> '二'");
        expect(readme).not.toContain("{{");

        const www = path.join(out, "app/src/main/assets/www");
        expect(await fs.readFile(path.join(www, "index.html"), "utf8")).toBe(input.indexHtmlOverride);
        expect(await fs.readFile(path.join(www, "assets", "game.js"), "utf8")).toBe(
            "console.log('game')",
        );
        expect(await fs.readFile(path.join(www, "素材", "中文 名.txt"), "utf8")).toBe("保持原样");
        await expect(fs.access(path.join(out, "app/src/main/assets/game.zip"))).rejects.toThrow();
        await expect(fs.access(path.join(out, "app/src/main/assets/game-info.json"))).rejects.toThrow();
        const shellConfig = JSON.parse(
            await fs.readFile(path.join(out, "app/src/main/assets/shell-config.json"), "utf8"),
        );
        expect(shellConfig).toEqual({
            schemaVersion: 1,
            orientation: "landscape",
            backgroundColor: "#ff123456",
        });
        await expect(fs.access(path.join(out, ".android-project-template.json"))).rejects.toThrow();
        const fore = await fs.readFile(
            stack(path.join(out, "app/src/main/res"), "mipmap-mdpi/ic_launcher.png"),
        );
        expect(fore.at(-1)).toBe(0);
    });

    it.skipIf(process.platform === "win32")("publishes the exported root with normal directory permissions", async () => {
        const { input } = await fixture();
        const result = await writeAndroidProject(input);
        expect((await fs.stat(result.outputPath)).mode & 0o777).toBe(0o755);
    });

    it("produces identical bytes for identical inputs", async () => {
        const { root, input } = await fixture();
        const first = await writeAndroidProject(input);
        const second = await writeAndroidProject({ ...input, outputName: "second" });
        async function readTree(dir: string, prefix = ""): Promise<Record<string, string>> {
            const result: Record<string, string> = {};
            for (const entry of (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) =>
                a.name.localeCompare(b.name),
            )) {
                const absolute = path.join(dir, entry.name);
                if (entry.isDirectory())
                    Object.assign(result, await readTree(absolute, prefix + entry.name + "/"));
                else
                    result[prefix + entry.name] = createHash("sha256")
                        .update(await fs.readFile(absolute))
                        .digest("hex");
            }
            return result;
        }
        expect(await readTree(first.outputPath)).toEqual(await readTree(second.outputPath));
        expect(root).toBeTruthy();
    });

    it("refuses to touch an existing destination, including an empty folder", async () => {
        const { input } = await fixture();
        const existing = path.join(input.outputDir, input.outputName);
        await fs.mkdir(existing, { recursive: true });
        await fs.writeFile(path.join(existing, "mine.txt"), "edited by hand", "utf8");
        await expect(writeAndroidProject(input)).rejects.toThrow(/already exists/);
        expect(await fs.readFile(path.join(existing, "mine.txt"), "utf8")).toBe("edited by hand");
        expect(await fs.readdir(input.outputDir)).toEqual([input.outputName]);
    });

    it("validates identity, the product name, and every icon slot before creating anything", async () => {
        const { input } = await fixture();
        await expect(writeAndroidProject({ ...input, applicationId: "not a package" })).rejects.toThrow(
            /application ID/,
        );
        const missing = { ...input.iconPngBySlot };
        delete missing[ANDROID_PROJECT_ICON_SLOTS[0].slot];
        await expect(writeAndroidProject({ ...input, iconPngBySlot: missing })).rejects.toThrow(
            /Missing Android launcher icon slot/,
        );
        for (const productName of ["bad\u0001name", "bad\u007fname", "bad\u0085name", "bad\ud800name", "bad\ufffename"]) {
            await expect(writeAndroidProject({ ...input, productName })).rejects.toThrow(
                /Invalid productName/,
            );
        }
        await expect(fs.readdir(input.outputDir).catch(() => [] as string[])).resolves.toEqual([]);
    });

    it("leaves no staging folder when the site cannot be written", async () => {
        const { input } = await fixture();
        await fs.mkdir(input.outputDir, { recursive: true });
        await fs.rm(input.sourceDir, { recursive: true, force: true });
        await expect(writeAndroidProject(input)).rejects.toThrow();
        expect(await fs.readdir(input.outputDir)).toEqual([]);
    });
});

describe("generated Android values", () => {
    it("encodes Android string resources without confusing XML and resource escaping", () => {
        const label = String.raw` A 'B' "C" @D ?E \F & < > 😀 `;
        expect(encodeAndroidStringResource(label)).toBe(
            String.raw`" A \'B\' \"C\" @D ?E \\F &amp; &lt; &gt; 😀 "`,
        );
    });

    it("normalizes launch colors and keeps official Gradle properties", () => {
        expect(androidLaunchColor("#ABC")).toBe("#ffaabbcc");
        expect(androidLaunchColor("rgb(64, 168, 196)")).toBe("#ff40a8c4");
        expect(androidLaunchColor("rgba(255, 255, 255, 0.5)")).toBe("#80ffffff");
        expect(androidLaunchColor("transparent")).toBe("#ff000000");
        expect(
            generateGradleProperties("org.gradle.jvmargs=-Xmx1g\nandroid.overridePathCheck=false\n"),
        ).toBe("org.gradle.jvmargs=-Xmx1g\nandroid.overridePathCheck=true\n");
    });

    it("refuses a template whose official placeholders are missing", () => {
        expect(() => generateAppBuildGradle("plugins { }\n", {
            applicationId: "com.example.a",
            versionCode: 3,
            versionName: "1.0.2",
        })).toThrow(/applicationId placeholder/);
    });
});

function stack(dir: string, relative: string): string {
    return path.join(dir, ...relative.split("/"));
}
