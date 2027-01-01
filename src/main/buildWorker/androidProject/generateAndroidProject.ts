import fs from "fs/promises";
import { createReadStream } from "fs";
import path from "path";
import crypto from "crypto";
import { FileZipOutput } from "../crossHost/archive";
import { writeZip, type ZipWriteEntry } from "../mobile/zipWriter";
import type { MobileShellOrientation } from "../mobile/mobileShellManifest";

/**
  * Exporting an editable Android Studio / Gradle project.
  *
  * The project is a snapshot: Studio writes nothing to the Android toolchain and
  * never reads the exported project back. Template files are trusted input from
  * Studio's own resources; everything derived from a project is either validated
  * or XML/JSON escaped here.
  */

export const ANDROID_PROJECT_TEMPLATE_VERSION = 1;
export const ANDROID_PROJECT_ARCHIVE = "game.zip";
export const ANDROID_PROJECT_INFO = "game-info.json";

/** The launcher icon slots the template's manifest references, in density order. */
export const ANDROID_PROJECT_ICON_SLOTS = [
    { slot: "mipmap-mdpi/ic_launcher.png", width: 48 },
    { slot: "mipmap-hdpi/ic_launcher.png", width: 72 },
    { slot: "mipmap-xhdpi/ic_launcher.png", width: 96 },
    { slot: "mipmap-xxhdpi/ic_launcher.png", width: 144 },
    { slot: "mipmap-xxxhdpi/ic_launcher.png", width: 192 },
] as const;

const TEMPLATE_ENTRIES = [
    ".gitignore",
    "README.md",
    "keystore.properties.example",
    "settings.gradle.kts",
    "build.gradle.kts",
    "gradle.properties",
    "gradlew",
    "gradlew.bat",
    "gradle",
    "app",
] as const;

const FIXED_MTIME = new Date(Date.UTC(2020, 0, 1));
const PACKAGE_ID = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

export type AndroidProjectGameInfo = {
    schemaVersion: 1;
    contentId: string;
    orientation: MobileShellOrientation;
    backgroundColor: string;
};

export type WriteAndroidProjectInput = {
    /** Absolute path of Studio's shipped template directory. */
    templateDir: string;
    /** Compiled static-site directory. Never modified. */
    sourceDir: string;
    /** Directory the project folder is created under. */
    outputDir: string;
    /** One path-safe directory name under outputDir. */
    outputName: string;
    applicationId: string;
    productName: string;
    versionName: string;
    versionCode: number;
    orientation: MobileShellOrientation;
    backgroundColor: string;
    /** Mobile variant of index.html, written over the site's copy. */
    indexHtmlOverride: string;
    /** Every slot declared by ANDROID_PROJECT_ICON_SLOTS → absolute PNG path. */
    iconPngBySlot: Record<string, string>;
};

/**
 * Encode text as the content of an Android `<string>` element.
 *
 * Android's resource parser runs after XML decoding, so XML escaping alone is
 * not enough: quotes and backslashes have their own meanings to aapt2. The
 * whole value is quoted to preserve edge whitespace and keep a leading @/?
 * literal; backslash escapes inside those quotes produce the original
 * characters. XML metacharacters are escaped last, after Android has seen
 * its own escapes.
 */
export function encodeAndroidStringResource(value: string): string {
    const androidEscaped = value
        .replaceAll("\\", "\\\\")
        .replaceAll('"', '\\"')
        .replaceAll("'", "\\'")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
    return '"' + androidEscaped + '"';
}

/** Whether a label contains a control character or an unpaired surrogate. */
function hasInvalidLabelCharacter(value: string): boolean {
    for (let index = 0; index < value.length;) {
        const codePoint = value.codePointAt(index) as number;
        if (
            codePoint <= 0x1f ||
            (codePoint >= 0x7f && codePoint <= 0x9f) ||
            (codePoint >= 0xd800 && codePoint <= 0xdfff) ||
            codePoint === 0xfffe ||
            codePoint === 0xffff
        ) {
            return true;
        }
        index += codePoint > 0xffff ? 2 : 1;
    }
    return false;
}

/**
  * Convert the common CSS color forms Studio's boot color can take into the
  * #AARRGGBB form Android resources accept. Unknown named colors fall back to
  * black; the runtime still applies the exact CSS value programmatically.
  */
export function androidLaunchColor(value: string): string {
    const color = value.trim().toLowerCase();
    const hex = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/);
    if (hex) {
        const digits = hex[1];
        if (digits.length === 3)
            return (
                "#ff" +
                digits
                    .split("")
                    .map((part) => part + part)
                    .join("")
            );
        if (digits.length === 6) return "#ff" + digits;
        return "#" + digits.slice(6, 8) + digits.slice(0, 6);
    }
    const rgb = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/);
    if (rgb) {
        const channel = (text: string) =>
            Math.max(0, Math.min(255, Number(text)))
                .toString(16)
                .padStart(2, "0");
        const alpha = rgb[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(rgb[4])));
        return (
            "#" +
            Math.round(alpha * 255)
                .toString(16)
                .padStart(2, "0") +
            channel(rgb[1]) +
            channel(rgb[2]) +
            channel(rgb[3])
        );
    }
    return "#ff000000";
}

/** Replace the generated nl.* keys in gradle.properties, leaving tuning keys intact. */
export function generateGradleProperties(
    template: string,
    input: Pick<WriteAndroidProjectInput, "applicationId" | "versionCode" | "versionName">,
): string {
    const kept = template.split(/\r?\n/).filter((line) => !line.startsWith("nl."));
    while (kept.length > 0 && kept[kept.length - 1].trim() === "") kept.pop();
    kept.push(
        "nl.applicationId=" + input.applicationId,
        "nl.versionCode=" + String(input.versionCode),
        "nl.versionName=" + input.versionName,
    );
    return kept.join("\n") + "\n";
}

function stringsXml(productName: string): string {
    return [
        '<?xml version="1.0" encoding="utf-8"?>',
        "<resources>",
        '    <string name="app_name" formatted="false">' +
            encodeAndroidStringResource(productName) +
            "</string>",
        "</resources>",
        "",
    ].join("\n");
}

function colorsXml(backgroundColor: string): string {
    return [
        '<?xml version="1.0" encoding="utf-8"?>',
        "<resources>",
        '    <color name="nl_launch_background">' + androidLaunchColor(backgroundColor) + "</color>",
        "</resources>",
        "",
    ].join("\n");
}

function assertOutputName(name: string): void {
    if (
        !name ||
        name === "." ||
        name === ".." ||
        name !== path.basename(name) ||
        /[\\/\u0000]/.test(name)
    ) {
        throw new Error("Invalid Android project output folder name: " + JSON.stringify(name));
    }
}

function safeSitePath(name: string): boolean {
    if (!name || name.startsWith("/") || name.includes("\\") || /[\u0000:\x00-\x1f]/.test(name))
        return false;
    return name.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

type SiteFile = { relativePath: string; absolutePath: string; size: number };

async function collectSiteFiles(sourceDir: string): Promise<SiteFile[]> {
    const files: SiteFile[] = [];
    const walk = async (dir: string, prefix: string): Promise<void> => {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        for (const entry of entries) {
            const absolutePath = path.join(dir, entry.name);
            const relativePath = prefix ? prefix + "/" + entry.name : entry.name;
            if (entry.isSymbolicLink())
                throw new Error("The compiled site contains a symlink: " + relativePath);
            if (entry.isDirectory()) {
                await walk(absolutePath, relativePath);
                continue;
            }
            if (!entry.isFile()) continue;
            if (!safeSitePath(relativePath))
                throw new Error("The compiled site contains a path Android cannot serve: " + relativePath);
            const stat = await fs.stat(absolutePath);
            files.push({ relativePath, absolutePath, size: stat.size });
        }
    };
    await walk(sourceDir, "");
    return files;
}

async function writeGameArchive(
    sourceDir: string,
    indexHtmlOverride: string,
    archivePath: string,
): Promise<void> {
    const files = await collectSiteFiles(sourceDir);
    if (!files.some((file) => file.relativePath === "index.html")) {
        // The override itself creates the entry; no original is required.
    }
    const entries: ZipWriteEntry[] = [];
    let insertedIndex = false;
    for (const file of files) {
        if (file.relativePath === "index.html") {
            if (insertedIndex) continue;
            insertedIndex = true;
            entries.push({
                name: "index.html",
                source: { kind: "buffer", data: Buffer.from(indexHtmlOverride, "utf8") },
            });
            continue;
        }
        entries.push({
            name: file.relativePath,
            source: {
                kind: "stream",
                size: file.size,
                open: () => createReadStream(file.absolutePath),
            },
        });
    }
    if (!insertedIndex)
        entries.push({
            name: "index.html",
            source: { kind: "buffer", data: Buffer.from(indexHtmlOverride, "utf8") },
        });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const output = await FileZipOutput.create(archivePath);
    try {
        await writeZip(output, entries, { mtime: FIXED_MTIME, allowZip64: true });
    } finally {
        await output.close();
    }
}

async function sha256File(filePath: string): Promise<string> {
    const hash = crypto.createHash("sha256");
    await new Promise<void>((resolve, reject) => {
        const stream = createReadStream(filePath);
        stream.on("data", (chunk) => hash.update(chunk));
        stream.on("end", () => resolve());
        stream.on("error", reject);
    });
    return hash.digest("hex");
}

function validateTemplateInput(input: WriteAndroidProjectInput): void {
    if (!PACKAGE_ID.test(input.applicationId))
        throw new Error("Invalid Android application ID: " + JSON.stringify(input.applicationId));
    if (!Number.isSafeInteger(input.versionCode) || input.versionCode <= 0)
        throw new Error("Invalid Android version code");
    for (const [name, value] of [
        ["versionName", input.versionName],
        ["productName", input.productName],
    ] as const) {
        if (/[\r\n\u0000]/.test(value) || value.trim() === "") throw new Error("Invalid " + name);
        if (name === "productName" && hasInvalidLabelCharacter(value))
            throw new Error("Invalid " + name);
    }
    if (
        input.orientation !== "auto" &&
        input.orientation !== "landscape" &&
        input.orientation !== "portrait"
    ) {
        throw new Error("Invalid mobile orientation");
    }
    if (
        typeof input.backgroundColor !== "string" ||
        input.backgroundColor.length > 128 ||
        /[\u0000-\u001f]/.test(input.backgroundColor)
    ) {
        throw new Error("Invalid launch background color");
    }
    for (const slot of ANDROID_PROJECT_ICON_SLOTS) {
        if (!input.iconPngBySlot[slot.slot])
            throw new Error("Missing Android launcher icon slot: " + slot.slot);
    }
    for (const slot of Object.keys(input.iconPngBySlot)) {
        if (!ANDROID_PROJECT_ICON_SLOTS.some((declared) => declared.slot === slot)) {
            throw new Error("Unexpected Android launcher icon slot: " + slot);
        }
    }
}

/** Copy only the template's declared top-level entries into the staging directory. */
async function copyTemplate(templateDir: string, stagingDir: string): Promise<void> {
    for (const entry of TEMPLATE_ENTRIES) {
        const source = path.join(templateDir, entry);
        const stat = await fs.lstat(source);
        if (stat.isSymbolicLink())
            throw new Error("Android project template contains a symlink: " + entry);
        if (stat.isDirectory()) {
            await fs.cp(source, path.join(stagingDir, entry), {
                recursive: true,
                dereference: false,
                errorOnExist: true,
                force: false,
                filter: (sourcePath) => {
                    const name = path.basename(sourcePath);
                    return (
                        name !== ".gradle" &&
                        name !== "build" &&
                        name !== ".idea" &&
                        name !== "local.properties" &&
                        !name.endsWith(".iml") &&
                        !name.endsWith(".jks") &&
                        !name.endsWith(".keystore")
                    );
                },
            });
        } else if (stat.isFile()) {
            await fs.mkdir(path.dirname(path.join(stagingDir, entry)), { recursive: true });
            await fs.copyFile(source, path.join(stagingDir, entry));
        } else {
            throw new Error("Unsupported entry in Android project template: " + entry);
        }
    }
}

export type AndroidProjectDestinationCheck = {
    destination: string;
    occupied: boolean;
};

/** ENOENT for the destination is only free when its existing ancestor is a directory. */
async function assertOutputDirectoryCanBeCreated(directory: string): Promise<void> {
    let current = directory;
    while (true) {
        try {
            const stat = await fs.stat(current);
            if (!stat.isDirectory())
                throw new Error("Build output path is not a directory: " + current);
            return;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
            const dangling = await fs.lstat(current).catch((linkError: NodeJS.ErrnoException) => {
                if (linkError.code === "ENOENT") return null;
                throw linkError;
            });
            if (dangling) throw new Error("Build output path is not a directory: " + current);
            const parent = path.dirname(current);
            if (parent === current) throw error;
            current = parent;
        }
    }
}

/**
 * Inspect the final destination without changing it. Only ENOENT means free:
 * a directory, file, symlink or dangling symlink all occupy the name, and any
 * other filesystem error propagates instead of being read as "available".
 */
export async function checkAndroidProjectDestination(
    outputDir: string,
    outputName: string,
): Promise<AndroidProjectDestinationCheck> {
    assertOutputName(outputName);
    const resolvedOutputDir = path.resolve(outputDir);
    const destination = path.join(resolvedOutputDir, outputName);
    if (path.dirname(destination) !== resolvedOutputDir)
        throw new Error("Invalid Android project output folder");
    try {
        await fs.lstat(destination);
        return { destination, occupied: true };
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            await assertOutputDirectoryCanBeCreated(resolvedOutputDir);
            return { destination, occupied: false };
        }
        throw error;
    }
}

export async function assertAndroidProjectDestinationAvailable(
    outputDir: string,
    outputName: string,
): Promise<void> {
    const check = await checkAndroidProjectDestination(outputDir, outputName);
    if (check.occupied)
        throw new Error(
            "Android project folder already exists and was not overwritten: " + check.destination,
        );
}

/**
  * Write one complete export. The destination is checked and only renamed into
  * place after every file exists; an existing destination is never removed or
  * overwritten, even if it is an empty folder or an earlier export.
  */
export async function writeAndroidProject(
    input: WriteAndroidProjectInput,
): Promise<{ outputPath: string; contentId: string }> {
    validateTemplateInput(input);
    assertOutputName(input.outputName);
    const outputDir = path.resolve(input.outputDir);
    const destination = path.join(outputDir, input.outputName);
    if (path.dirname(destination) !== outputDir)
        throw new Error("Invalid Android project output folder");
    const initial = await checkAndroidProjectDestination(outputDir, input.outputName);
    if (initial.occupied) {
        throw new Error(
            "Android project folder already exists and was not overwritten: " + destination,
        );
    }
    await fs.mkdir(outputDir, { recursive: true });
    const staging = await fs.mkdtemp(path.join(outputDir, "." + input.outputName + ".tmp-"));
    try {
        await copyTemplate(input.templateDir, staging);
        const appMain = path.join(staging, "app", "src", "main");
        const resDir = path.join(appMain, "res");
        await fs.mkdir(path.join(resDir, "values"), { recursive: true });
        await fs.writeFile(
            path.join(resDir, "values", "strings.xml"),
            stringsXml(input.productName),
            "utf8",
        );
        await fs.writeFile(
            path.join(resDir, "values", "colors.xml"),
            colorsXml(input.backgroundColor),
            "utf8",
        );
        for (const slot of ANDROID_PROJECT_ICON_SLOTS) {
            const target = path.join(resDir, ...slot.slot.split("/"));
            await fs.mkdir(path.dirname(target), { recursive: true });
            await fs.copyFile(input.iconPngBySlot[slot.slot], target);
        }
        const assetsDir = path.join(appMain, "assets");
        await fs.mkdir(assetsDir, { recursive: true });
        const archivePath = path.join(assetsDir, ANDROID_PROJECT_ARCHIVE);
        await writeGameArchive(input.sourceDir, input.indexHtmlOverride, archivePath);
        const contentId = await sha256File(archivePath);
        const info: AndroidProjectGameInfo = {
            schemaVersion: 1,
            contentId,
            orientation: input.orientation,
            backgroundColor: input.backgroundColor,
        };
        await fs.writeFile(
            path.join(assetsDir, ANDROID_PROJECT_INFO),
            JSON.stringify(info, null, 2) + "\n",
            "utf8",
        );

        const templateProperties = await fs.readFile(
            path.join(input.templateDir, "gradle.properties"),
            "utf8",
        );
        await fs.writeFile(
            path.join(staging, "gradle.properties"),
            generateGradleProperties(templateProperties, input),
            "utf8",
        );
        const readmePath = path.join(staging, "README.md");
        const readme = await fs.readFile(readmePath, "utf8");
        await fs.writeFile(
            readmePath,
            readme
                .replaceAll("{{PRODUCT_NAME}}", () => input.productName.replace(/[\r\n]+/g, " "))
                .replaceAll("{{VERSION}}", () => input.versionName),
            "utf8",
        );
        if (process.platform !== "win32") await fs.chmod(path.join(staging, "gradlew"), 0o755);

        const finalCheck = await checkAndroidProjectDestination(outputDir, input.outputName);
        if (finalCheck.occupied) {
            throw new Error(
                "Android project folder already exists and was not overwritten: " + destination,
            );
        }
        // mkdtemp is private (0700) so a half-written export cannot be read by
        // another user. Once complete, the root gets the ordinary directory mode;
        // renaming it keeps the mode and publishes it at its final path.
        if (process.platform !== "win32") await fs.chmod(staging, 0o755);
        await fs.rename(staging, destination);
        return { outputPath: destination, contentId };
    } catch (error) {
        await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
        throw error;
    }
}
