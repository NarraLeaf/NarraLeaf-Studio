#!/usr/bin/env node

/*
 * Stage the editable Android Studio project template into resources/android-project.
 *
 * The Kotlin shell is not maintained in this repository. Every Kotlin source and
 * resource file below comes verbatim from a pinned NarraLeaf/Studio-Shell commit,
 * and the whole source tree is checked against a single SHA-256 digest before
 * anything is written. Studio only adds the project files around it (README,
 * keystore example, .gitignore) and the pinned Gradle wrapper files.
 *
 * The staged tree is generated, never committed (resources/android-project/ is
 * ignored by Git), exactly like the code-signing tools prepared by
 * prepare-codesign-tools.js. Studio is packaged with it under resources/ so an
 * author export needs no network and no Android toolchain.
 *
 * Gradle wrapper binaries are deliberately absent from the repository. The
 * wrapper scripts and jar are fetched from the Gradle v8.7.0 tag and verified
 * against fixed SHA-256 values; gradle-wrapper.properties pins the distribution
 * URL and its official distributionSha256Sum.
 */

const { createHash } = require('crypto');
const fs = require('fs');
const path = require('path');
const { rootDir } = require('./utils');

/** Studio-Shell commit whose official Android source this template mirrors. */
const STUDIO_SHELL_COMMIT = 'c1a76c042c0aa75b76729e18c6889979ffb7d1c1';
const STUDIO_SHELL_BASE = `https://raw.githubusercontent.com/NarraLeaf/Studio-Shell/${STUDIO_SHELL_COMMIT}/android/`;

/**
 * Every file under Studio-Shell's android/ directory at the pinned commit, in
 * the canonical order used by the digest below.
 */
const STUDIO_SHELL_FILES = [
    'app/build.gradle.kts',
    'app/src/main/AndroidManifest.xml',
    'app/src/main/kotlin/com/narraleaf/shell/ContentDecoder.kt',
    'app/src/main/kotlin/com/narraleaf/shell/MainActivity.kt',
    'app/src/main/kotlin/com/narraleaf/shell/Mime.kt',
    'app/src/main/kotlin/com/narraleaf/shell/NativeContentDecoder.kt',
    'app/src/main/kotlin/com/narraleaf/shell/ShellConfig.kt',
    'app/src/main/kotlin/com/narraleaf/shell/WwwServer.kt',
    'app/src/main/res/mipmap-hdpi/ic_launcher.png',
    'app/src/main/res/mipmap-mdpi/ic_launcher.png',
    'app/src/main/res/mipmap-xhdpi/ic_launcher.png',
    'app/src/main/res/mipmap-xxhdpi/ic_launcher.png',
    'app/src/main/res/mipmap-xxxhdpi/ic_launcher.png',
    'app/src/main/res/values/themes.xml',
    'build.gradle.kts',
    'gradle.properties',
    'settings.gradle.kts',
];

/**
 * SHA-256 of the canonical file stream: for each file in STUDIO_SHELL_FILES
 * order, UTF-8 relative path, NUL, decimal byte length, NUL, then the bytes.
 */
const STUDIO_SHELL_TREE_SHA256 = '330885c58919e2d0e7f3d3c6a066d4057492457ff00559c6983cddd32ef061be';

/**
 * Gradle 8.7 wrapper, matching the Gradle version Studio-Shell's CI uses for the
 * Android shell. Copied from Gradle's official repository at tag v8.7.0.
 */
const GRADLE_VERSION = '8.7';
const GRADLE_BASE = 'https://raw.githubusercontent.com/gradle/gradle/v8.7.0/';
const GRADLE_DISTRIBUTION_SHA256 = '544c35d6bd849ae8a5ed0bcea39ba677dc40f49df7d1835561582da2009b961d';
const GRADLE_WRAPPER_FILES = {
    gradlew: {
        url: `${GRADLE_BASE}gradlew`,
        sha256: 'bf2ca3f9d7c42b831380b47ab9e7594ddc33054b3e09253a0c4862353d5d604b',
    },
    'gradlew.bat': {
        url: `${GRADLE_BASE}gradlew.bat`,
        sha256: 'e54283c0f86074fa408c1161d08ef8f63992323a8c940c66f3626e8abc5bd8cc',
    },
    'gradle/wrapper/gradle-wrapper.jar': {
        url: `${GRADLE_BASE}gradle/wrapper/gradle-wrapper.jar`,
        sha256: 'cb0da6751c2b753a16ac168bb354870ebb1e162e9083f116729cec9c781156b8',
    },
};
const GRADLE_WRAPPER_PROPERTIES = [
    'distributionBase=GRADLE_USER_HOME',
    'distributionPath=wrapper/dists',
    `distributionUrl=https\\://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip`,
    `distributionSha256Sum=${GRADLE_DISTRIBUTION_SHA256}`,
    'networkTimeout=10000',
    'validateDistributionUrl=true',
    'zipStoreBase=GRADLE_USER_HOME',
    'zipStorePath=wrapper/dists',
    '',
].join('\n');

/** Studio-owned project files copied alongside the upstream Android source. */
const OVERLAY_DIR = path.join(rootDir, 'project', 'android-project-template');
const OVERLAY_FILES = ['README.md', 'keystore.properties.example', '.gitignore'];

const TARGET_DIR = path.join(rootDir, 'resources', 'android-project');
const MANIFEST_NAME = '.android-project-template.json';

function sha256(buffer) {
    return createHash('sha256').update(buffer).digest('hex');
}

function sourceTreeDigest(files) {
    const hash = createHash('sha256');
    for (const relative of STUDIO_SHELL_FILES) {
        const bytes = files.get(relative);
        if (!bytes) throw new Error(`missing source file: ${relative}`);
        hash.update(relative);
        hash.update('\0');
        hash.update(String(bytes.length));
        hash.update('\0');
        hash.update(bytes);
    }
    return hash.digest('hex');
}

async function download(url, expectedSha256 = null) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`GET ${url} failed with HTTP ${response.status}`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (expectedSha256 !== null) {
        const actual = sha256(bytes);
        if (actual !== expectedSha256) {
            throw new Error(
                `checksum mismatch for ${url}\n  expected ${expectedSha256}\n  actual   ${actual}`,
            );
        }
    }
    return bytes;
}

function readManifest() {
    try {
        return JSON.parse(fs.readFileSync(path.join(TARGET_DIR, MANIFEST_NAME), 'utf8'));
    } catch {
        return null;
    }
}

function overlayFiles() {
    const files = new Map();
    for (const relative of OVERLAY_FILES) {
        const file = path.join(OVERLAY_DIR, relative);
        if (!fs.existsSync(file)) {
            throw new Error(`missing Android project template overlay file: ${file}`);
        }
        files.set(relative, fs.readFileSync(file));
    }
    return files;
}

function stagedIsCurrent(manifest, overlay) {
    if (manifest === null) return false;
    if (manifest.studioShellCommit !== STUDIO_SHELL_COMMIT) return false;
    if (manifest.sourceTreeSha256 !== STUDIO_SHELL_TREE_SHA256) return false;
    if (manifest.gradleVersion !== GRADLE_VERSION) return false;
    if (manifest.gradleDistributionSha256 !== GRADLE_DISTRIBUTION_SHA256) return false;
    const overlayDigests = Object.fromEntries([...overlay].map(([name, bytes]) => [name, sha256(bytes)]));
    if (JSON.stringify(manifest.overlay) !== JSON.stringify(overlayDigests)) return false;
    const files = manifest.files;
    if (!files || typeof files !== 'object') return false;
    for (const [relative, expected] of Object.entries(files)) {
        const file = path.join(TARGET_DIR, relative);
        if (!fs.existsSync(file)) return false;
        if (sha256(fs.readFileSync(file)) !== expected) return false;
    }
    return true;
}

(async () => {
    const overlay = overlayFiles();
    if (stagedIsCurrent(readManifest(), overlay)) {
        console.log(`[android-project] Studio-Shell ${STUDIO_SHELL_COMMIT.slice(0, 12)} already staged, nothing to do`);
        return;
    }

    const sourceFiles = new Map();
    for (const relative of STUDIO_SHELL_FILES) {
        sourceFiles.set(relative, await download(`${STUDIO_SHELL_BASE}${relative}`));
    }
    const actualTree = sourceTreeDigest(sourceFiles);
    if (actualTree !== STUDIO_SHELL_TREE_SHA256) {
        throw new Error(
            'Studio-Shell Android source does not match the pinned digest\n'
            + `  commit   ${STUDIO_SHELL_COMMIT}\n`
            + `  expected ${STUDIO_SHELL_TREE_SHA256}\n`
            + `  actual   ${actualTree}`,
        );
    }

    const wrapperFiles = new Map();
    for (const [relative, spec] of Object.entries(GRADLE_WRAPPER_FILES)) {
        wrapperFiles.set(relative, await download(spec.url, spec.sha256));
    }

    const stagingDir = `${TARGET_DIR}.staging-${process.pid}`;
    try {
        fs.rmSync(stagingDir, { recursive: true, force: true });
        fs.mkdirSync(stagingDir, { recursive: true });

        const write = (relative, bytes) => {
            const target = path.join(stagingDir, relative);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, bytes);
        };

        const stagedFiles = new Map();
        for (const [relative, bytes] of sourceFiles) {
            write(relative, bytes);
            stagedFiles.set(relative, bytes);
        }
        for (const [relative, bytes] of wrapperFiles) {
            write(relative, bytes);
            stagedFiles.set(relative, bytes);
        }
        const wrapperProperties = Buffer.from(GRADLE_WRAPPER_PROPERTIES, 'utf8');
        write('gradle/wrapper/gradle-wrapper.properties', wrapperProperties);
        stagedFiles.set('gradle/wrapper/gradle-wrapper.properties', wrapperProperties);
        for (const [relative, bytes] of overlay) {
            write(relative, bytes);
            stagedFiles.set(relative, bytes);
        }
        if (process.platform !== 'win32') {
            fs.chmodSync(path.join(stagingDir, 'gradlew'), 0o755);
        }

        const manifest = {
            studioShellCommit: STUDIO_SHELL_COMMIT,
            sourceTreeSha256: STUDIO_SHELL_TREE_SHA256,
            gradleVersion: GRADLE_VERSION,
            gradleDistributionSha256: GRADLE_DISTRIBUTION_SHA256,
            overlay: Object.fromEntries([...overlay].map(([name, bytes]) => [name, sha256(bytes)])),
            files: Object.fromEntries([...stagedFiles].map(([name, bytes]) => [name, sha256(bytes)])),
        };
        fs.writeFileSync(
            path.join(stagingDir, MANIFEST_NAME),
            JSON.stringify(manifest, null, 2) + '\n',
            'utf8',
        );

        fs.rmSync(TARGET_DIR, { recursive: true, force: true });
        fs.mkdirSync(path.dirname(TARGET_DIR), { recursive: true });
        fs.renameSync(stagingDir, TARGET_DIR);
    } catch (error) {
        fs.rmSync(stagingDir, { recursive: true, force: true });
        throw error;
    }

    console.log(
        `[android-project] Staged Studio-Shell ${STUDIO_SHELL_COMMIT.slice(0, 12)} and Gradle ${GRADLE_VERSION} wrapper `
        + `to ${path.relative(rootDir, TARGET_DIR)}`,
    );
})().catch((error) => {
    console.error(`[android-project] ${error.stack || error.message || error}`);
    process.exit(1);
});
