import type { GameBuildArch, GameBuildDesktopPlatform } from "@shared/types/gameBuild";
import { isLoopbackAddress } from "@shared/utils/ownLoopbackGuard";
// By path rather than as `electron/checksums.json`: `electron` is external in every main-process
// bundle (project/build/main-bundles.js), and a specifier under an external package stays a
// `require` - of a package an installed Studio does not have. A path is a file, and is inlined.
import electronPackageChecksums from "../../../node_modules/electron/checksums.json";

/**
 * Which Electron release archive a desktop target is packaged from: its name, its address, and the
 * sha256 it must have.
 *
 * Nothing here touches a network or a disk, so the manager plans a build's downloads before the
 * compile and the worker reaches the same answer when it fetches (`electronRelease.ts`).
 *
 * ## The checksum
 *
 * Read from `checksums.json` in the `electron` npm package when Studio is bundled, and carried in
 * the bundle. The address an archive is served from has no say in which bytes are accepted.
 *
 * The table covers one Electron version, the one Studio was built with. That is also the version a
 * game is packaged with (`process.versions.electron`), because Studio is packaged from the same
 * `node_modules/electron` its bundles are built against. Where Studio runs on another Electron than
 * it was bundled with, the archive has no entry and is refused by name.
 *
 * ## The address
 *
 * `<mirror><directory>/<file>`, the way `@electron/get` composes it. The mirror is the Studio
 * setting `build.electronMirror`, else the environment's (`ELECTRON_MIRROR` and its npm spellings),
 * else the official releases - the order the build tooling mirror follows too. The directory and
 * the file name are the environment's (`ELECTRON_CUSTOM_DIR`, `ELECTRON_CUSTOM_FILENAME`) where it
 * gives them. The address is composed here and handed to the downloader whole, so the one a build
 * log names is the one that was asked.
 *
 * It has to be `https:`; plain `http:` is taken only for a loopback address. A version from the
 * environment (`ELECTRON_CUSTOM_VERSION`) other than the one being packaged is refused.
 */

/** Electron's names for the platforms it publishes a release archive for. */
export type ElectronReleasePlatform = "win32" | "darwin" | "linux";
/** The architectures a game is packaged for. */
export type ElectronReleaseArch = "x64" | "arm64";

/** Where Electron publishes its releases; `@electron/get`'s own default. */
export const OFFICIAL_ELECTRON_RELEASES = "https://github.com/electron/electron/releases/download/";

/**
 * The sha256 of every file of the Electron release Studio was built with, by file name.
 *
 * Typed loosely on purpose: the keys carry a version, so the literal type would change with every
 * Electron update.
 */
export const PINNED_ELECTRON_CHECKSUMS: Readonly<Record<string, string>> = electronPackageChecksums;

/** What chose the mirror: nothing (the official releases), the Studio setting, or a variable by name. */
export type ElectronReleaseSource =
    | { kind: "official" }
    | { kind: "setting" }
    | { kind: "environment"; variable: string };

export type ElectronReleasePlan = {
    /** `electron-v<version>-<platform>-<arch>.zip`, the name Electron publishes it under. */
    fileName: string;
    /** The address it is fetched from. */
    url: string;
    /** The sha256 it is accepted with, lowercase hex. */
    sha256: string;
    source: ElectronReleaseSource;
};

const ELECTRON_PLATFORMS: Record<GameBuildDesktopPlatform, ElectronReleasePlatform> = {
    windows: "win32",
    macos: "darwin",
    linux: "linux",
};

/**
 * The release archives a desktop target is made from: one, or both halves of a universal macOS app.
 */
export function electronReleasesForTarget(
    platform: GameBuildDesktopPlatform,
    arch: GameBuildArch,
): Array<{ platform: ElectronReleasePlatform; arch: ElectronReleaseArch }> {
    const archs: ElectronReleaseArch[] = arch === "universal" ? ["x64", "arm64"] : [arch];
    return archs.map(each => ({ platform: ELECTRON_PLATFORMS[platform], arch: each }));
}

export function electronReleaseFileName(
    version: string,
    platform: ElectronReleasePlatform,
    arch: ElectronReleaseArch,
): string {
    return `electron-v${version}-${platform}-${arch}.zip`;
}

/** The Electron version a checksum table is for, read off its file names; null for a table without one. */
export function pinnedElectronVersion(
    checksums: Readonly<Record<string, string>> = PINNED_ELECTRON_CHECKSUMS,
): string | null {
    for (const name of Object.keys(checksums)) {
        const match = /^electron-v(.+)-win32-x64\.zip$/.exec(name);
        if (match) {
            return match[1];
        }
    }
    return null;
}

type ElectronGetSetting = "mirror" | "customDir" | "customFilename" | "customVersion";

/**
 * The variables `@electron/get` reads one of its settings from, in the order it reads them
 * (`mirrorVar` in its artifact-utils): npm's configuration, then a package's, then the plain one.
 */
function electronGetVariables(setting: ElectronGetSetting): string[] {
    const snake = setting.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
    return [...new Set([
        `npm_config_electron_${setting.toLowerCase()}`,
        `NPM_CONFIG_ELECTRON_${snake.toUpperCase()}`,
        `npm_config_electron_${snake}`,
        `npm_package_config_electron_${setting}`,
        `npm_package_config_electron_${snake}`,
        `ELECTRON_${snake.toUpperCase()}`,
    ])];
}

/** The first of those variables that says something, with its name. */
function readElectronGetVariable(
    setting: ElectronGetSetting,
    env: NodeJS.ProcessEnv,
): { variable: string; value: string } | null {
    for (const variable of electronGetVariables(setting)) {
        const value = env[variable]?.trim();
        if (value) {
            return { variable, value };
        }
    }
    return null;
}

/** How a build log and an error name what chose the mirror. */
export function describeElectronReleaseSource(source: ElectronReleaseSource): string {
    switch (source.kind) {
        case "official":
            return "the official Electron releases";
        case "setting":
            return "the Electron download mirror setting";
        case "environment":
            return `the ${source.variable} environment variable`;
    }
}

/**
 * The archive for one platform and architecture of one Electron version, or an error that says why
 * there is none to fetch: an address that is not `https:`, or a file the checksum table does not
 * list. Either stops the build; there is no other source to fall back to.
 */
export function planElectronRelease(input: {
    version: string;
    platform: ElectronReleasePlatform;
    arch: ElectronReleaseArch;
    /** `build.electronMirror` as the author set it. Empty or absent leaves it to the environment. */
    mirror?: string;
    /** The process environment; a parameter for the tests. */
    env?: NodeJS.ProcessEnv;
    /** The checksum table; a parameter for the tests. */
    checksums?: Readonly<Record<string, string>>;
}): ElectronReleasePlan {
    const env = input.env ?? process.env;
    const checksums = input.checksums ?? PINNED_ELECTRON_CHECKSUMS;
    const version = input.version.replace(/^v/, "");
    const fileName = electronReleaseFileName(version, input.platform, input.arch);

    const otherVersion = readElectronGetVariable("customVersion", env);
    if (otherVersion && otherVersion.value.replace(/^v/, "") !== version) {
        throw new Error(
            `The ${otherVersion.variable} environment variable asks for Electron ${otherVersion.value} in place of `
            + `${version}, the version this build packages and the only one this Studio carries checksums for, `
            + "so nothing is downloaded. Clear the variable to build.",
        );
    }

    const fromSetting = input.mirror?.trim();
    const fromEnvironment = fromSetting ? null : readElectronGetVariable("mirror", env);
    const source: ElectronReleaseSource = fromSetting
        ? { kind: "setting" }
        : fromEnvironment ? { kind: "environment", variable: fromEnvironment.variable } : { kind: "official" };
    const mirror = fromSetting || fromEnvironment?.value || OFFICIAL_ELECTRON_RELEASES;
    const directory = (readElectronGetVariable("customDir", env)?.value ?? `v${version}`)
        .replace("{{ version }}", version);
    const file = readElectronGetVariable("customFilename", env)?.value ?? fileName;
    const url = `${mirror}${directory}/${file}`;
    requireTransportSecurity(url, mirror, source);

    const sha256 = checksums[fileName]?.trim().toLowerCase();
    if (!sha256 || !/^[0-9a-f]{64}$/.test(sha256)) {
        throw new Error(
            `${fileName} is not downloaded from ${url}: this Studio carries no checksum to check it against. `
            + describeCarriedChecksums(checksums, version),
        );
    }
    return { fileName, url, sha256, source };
}

/** Why the table has no entry for a file of `version`, as far as the table itself can say. */
function describeCarriedChecksums(checksums: Readonly<Record<string, string>>, version: string): string {
    const carried = pinnedElectronVersion(checksums);
    if (!carried) {
        return "Its checksum table names no Electron release.";
    }
    if (carried !== version) {
        return `It carries those of Electron ${carried}, the version it was built with, and is running on Electron ${version}.`;
    }
    return `It carries those of Electron ${carried}, and that release lists no such file.`;
}

/** Requires `https:`, or `http:` to a loopback address. */
function requireTransportSecurity(url: string, mirror: string, source: ElectronReleaseSource): void {
    let parsed: URL | null = null;
    try {
        parsed = new URL(url);
    } catch {
        // Reported below, with the address as it was given.
    }
    if (parsed?.protocol === "https:") {
        return;
    }
    if (parsed?.protocol === "http:" && isLoopbackAddress(parsed.hostname)) {
        return;
    }
    throw new Error(
        `The Electron mirror ${mirror} (from ${describeElectronReleaseSource(source)}) is not an https address, `
        + "so nothing is downloaded from it. Use an https mirror, or clear it to download from "
        + `${OFFICIAL_ELECTRON_RELEASES}. Plain http is accepted only for a loopback address such as 127.0.0.1.`,
    );
}
