import { createRequire } from "module";
import path from "path";
import { describe, expect, it } from "vitest";
import type { BuildOptions } from "esbuild";
import {
    OFFICIAL_ELECTRON_RELEASES,
    PINNED_ELECTRON_CHECKSUMS,
    describeElectronReleaseSource,
    electronReleaseFileName,
    electronReleasesForTarget,
    pinnedElectronVersion,
    planElectronRelease,
} from "./electronReleaseSource";

const require_ = createRequire(__filename);
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");

/** A table for a release that does not exist, so no test depends on which Electron is installed. */
const VERSION = "99.1.2";
const SHA = "a".repeat(64);
const CHECKSUMS = {
    [`electron-v${VERSION}-win32-x64.zip`]: SHA,
    [`electron-v${VERSION}-linux-x64.zip`]: "b".repeat(64),
    [`electron-v${VERSION}-darwin-arm64.zip`]: "c".repeat(64),
};

function plan(overrides: Partial<Parameters<typeof planElectronRelease>[0]> = {}) {
    return planElectronRelease({
        version: VERSION,
        platform: "linux",
        arch: "x64",
        env: {},
        checksums: CHECKSUMS,
        ...overrides,
    });
}

/*
 * The table every Electron download is checked against. It is the installed `electron` package's
 * own, and it has to be in the bundle: an installed Studio has no `electron` package to read it from.
 */
describe("the checksums Studio carries", () => {
    const installed = require_(path.join(REPO_ROOT, "node_modules", "electron", "package.json")) as { version: string };

    it("are those of the Electron this checkout is built and packaged with", () => {
        expect(pinnedElectronVersion()).toBe(installed.version);
    });

    it("cover every platform and architecture a game can be packaged for", () => {
        for (const platform of ["windows", "macos", "linux"] as const) {
            for (const arch of ["x64", "arm64", ...(platform === "macos" ? ["universal" as const] : [])] as const) {
                for (const release of electronReleasesForTarget(platform, arch)) {
                    const name = electronReleaseFileName(installed.version, release.platform, release.arch);
                    expect(PINNED_ELECTRON_CHECKSUMS[name], name).toMatch(/^[0-9a-f]{64}$/);
                }
            }
        }
    });

    it("are inlined into the build worker's bundle rather than required from the electron package", async () => {
        const bundles = require_(path.join(REPO_ROOT, "project", "build", "main-bundles.js")) as {
            mainProcessBundleOptions(name: string, options: { dev: boolean }): BuildOptions;
        };
        const esbuild = await import("esbuild");
        const result = await esbuild.build({
            ...bundles.mainProcessBundleOptions("buildWorker", { dev: true }),
            entryPoints: undefined,
            stdin: {
                contents: 'export { PINNED_ELECTRON_CHECKSUMS } from "./electronReleaseSource";',
                resolveDir: __dirname,
                loader: "ts",
            },
            write: false,
            metafile: true,
            logLevel: "silent",
        });
        const inputs = Object.keys(result.metafile?.inputs ?? {});
        expect(inputs.some(input => /node_modules[\\/]electron[\\/]checksums\.json$/.test(input))).toBe(true);
        const bundle = result.outputFiles?.[0]?.text ?? "";
        expect(bundle).toContain(PINNED_ELECTRON_CHECKSUMS[
            electronReleaseFileName(installed.version, "linux", "x64")
        ]);
        expect(bundle).not.toMatch(/require\(["'][^"']*checksums\.json["']\)/);
    }, 60_000);
});

describe("electronReleasesForTarget", () => {
    it("names Electron's platform and the one architecture", () => {
        expect(electronReleasesForTarget("windows", "arm64")).toEqual([{ platform: "win32", arch: "arm64" }]);
        expect(electronReleasesForTarget("linux", "x64")).toEqual([{ platform: "linux", arch: "x64" }]);
    });

    it("takes both halves for a universal macOS app", () => {
        expect(electronReleasesForTarget("macos", "universal")).toEqual([
            { platform: "darwin", arch: "x64" },
            { platform: "darwin", arch: "arm64" },
        ]);
    });
});

describe("planElectronRelease", () => {
    it("takes the archive from the official releases when nothing names a mirror", () => {
        expect(plan()).toEqual({
            fileName: `electron-v${VERSION}-linux-x64.zip`,
            url: `${OFFICIAL_ELECTRON_RELEASES}v${VERSION}/electron-v${VERSION}-linux-x64.zip`,
            sha256: "b".repeat(64),
            source: { kind: "official" },
        });
    });

    it("composes the Studio setting's mirror the way the official address is laid out", () => {
        const planned = plan({ mirror: " https://mirror.example/electron/ " });

        expect(planned.url).toBe(`https://mirror.example/electron/v${VERSION}/electron-v${VERSION}-linux-x64.zip`);
        expect(planned.source).toEqual({ kind: "setting" });
    });

    it("takes the checksum from the table and never from the address", () => {
        const official = plan({ platform: "win32" });
        const mirrored = plan({ platform: "win32", mirror: "https://mirror.example/electron/" });

        expect(official.sha256).toBe(SHA);
        expect(mirrored.sha256).toBe(SHA);
    });

    it("honours the environment's mirror, and says which variable it was", () => {
        const planned = plan({ env: { ELECTRON_MIRROR: "https://env.example/electron/" } });

        expect(planned.url).toBe(`https://env.example/electron/v${VERSION}/electron-v${VERSION}-linux-x64.zip`);
        expect(planned.source).toEqual({ kind: "environment", variable: "ELECTRON_MIRROR" });
        expect(describeElectronReleaseSource(planned.source)).toBe("the ELECTRON_MIRROR environment variable");
    });

    it("takes the setting's mirror ahead of the environment's", () => {
        const planned = plan({
            mirror: "https://mirror.example/electron/",
            env: { ELECTRON_MIRROR: "https://env.example/electron/", ELECTRON_CUSTOM_DIR: "{{ version }}" },
        });

        // The mirror is the setting's; the layout the environment describes still applies.
        expect(planned.url).toBe(`https://mirror.example/electron/${VERSION}/electron-v${VERSION}-linux-x64.zip`);
        expect(planned.source).toEqual({ kind: "setting" });
    });

    it("reads npm's spelling of the mirror ahead of the plain variable, as @electron/get does", () => {
        const planned = plan({
            env: {
                ELECTRON_MIRROR: "https://plain.example/",
                npm_config_electron_mirror: "https://npm.example/",
            },
        });

        expect(planned.url.startsWith("https://npm.example/")).toBe(true);
        expect(planned.source).toEqual({ kind: "environment", variable: "npm_config_electron_mirror" });
    });

    it("lays the address out as the environment says its mirror is laid out", () => {
        const planned = plan({
            env: {
                ELECTRON_MIRROR: "https://env.example/electron/",
                ELECTRON_CUSTOM_DIR: "{{ version }}",
                ELECTRON_CUSTOM_FILENAME: "electron-linux.zip",
            },
        });

        expect(planned.url).toBe(`https://env.example/electron/${VERSION}/electron-linux.zip`);
        // What is accepted is still the release's own file, whatever the mirror calls it.
        expect(planned.fileName).toBe(`electron-v${VERSION}-linux-x64.zip`);
        expect(planned.sha256).toBe("b".repeat(64));
    });

    it("refuses a version from the environment other than the one being packaged", () => {
        expect(() => plan({ env: { ELECTRON_CUSTOM_VERSION: "97.0.0" } })).toThrow(
            `The ELECTRON_CUSTOM_VERSION environment variable asks for Electron 97.0.0 in place of ${VERSION}`,
        );
        // The same version, with or without its prefix, asks for nothing else.
        expect(plan({ env: { ELECTRON_CUSTOM_VERSION: `v${VERSION}` } }).source).toEqual({ kind: "official" });
    });

    it("refuses a mirror that is not https, whichever place named it", () => {
        expect(() => plan({ mirror: "http://mirror.example/electron/" }))
            .toThrow(/http:\/\/mirror\.example\/electron\/ \(from the Electron download mirror setting\) is not an https address/);
        expect(() => plan({ env: { ELECTRON_MIRROR: "http://env.example/electron/" } }))
            .toThrow(/from the ELECTRON_MIRROR environment variable\) is not an https address/);
        expect(() => plan({ mirror: "ftp://mirror.example/electron/" })).toThrow(/not an https address/);
        expect(() => plan({ mirror: "file:///srv/electron/" })).toThrow(/not an https address/);
        expect(() => plan({ mirror: "mirror.example/electron/" })).toThrow(/not an https address/);
    });

    it("takes plain http only from a loopback address", () => {
        expect(plan({ mirror: "http://127.0.0.1:8080/electron/" }).url)
            .toBe(`http://127.0.0.1:8080/electron/v${VERSION}/electron-v${VERSION}-linux-x64.zip`);
        expect(plan({ mirror: "http://[::1]:8080/electron/" }).source).toEqual({ kind: "setting" });
        expect(() => plan({ mirror: "http://192.168.1.10/electron/" })).toThrow(/not an https address/);
        // A name is not an address: what `localhost` resolves to is the machine's to say, not this
        // module's, so it is held to https like any other name.
        expect(() => plan({ mirror: "http://localhost:8080/electron/" })).toThrow(/not an https address/);
    });

    it("refuses an archive the table does not list, naming it and where it would have come from", () => {
        expect(() => plan({ arch: "arm64" })).toThrow(
            new RegExp(
                `electron-v${VERSION}-linux-arm64\\.zip is not downloaded from `
                + `https://github\\.com/electron/electron/releases/download/v${VERSION}/electron-v${VERSION}-linux-arm64\\.zip`
                + ".*carries no checksum",
            ),
        );
    });

    it("says so when Studio runs on another Electron than the one whose checksums it carries", () => {
        expect(() => plan({ version: "98.0.0" })).toThrow(
            `It carries those of Electron ${VERSION}, the version it was built with, and is running on Electron 98.0.0.`,
        );
    });

    it("refuses an entry that is not a sha256", () => {
        expect(() => plan({ checksums: { [`electron-v${VERSION}-linux-x64.zip`]: "not-a-digest" } }))
            .toThrow(/carries no checksum/);
        expect(() => plan({ checksums: {} })).toThrow(/names no Electron release/);
    });
});
