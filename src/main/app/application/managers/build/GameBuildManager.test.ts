import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameBuildStateSnapshot } from "@shared/types/gameBuild";
import type { GameRuntimeLaunchEntry } from "@shared/types/gameRuntime";
import { forgetWorkspaceFreeze, reportWorkspaceFreeze } from "../../utils/workspaceFreeze";
import {
    androidLacksPlayPackage,
    androidOutputNames,
    deriveGameAppId,
    GameBuildManager,
    gameFusesForPlatform,
    hasSigningIdentityForPlatform,
    isDesktopTarget,
    isMobileTarget,
    hostElectronServesTarget,
    planElectronDownloads,
    resolveElectronDistDirForApp,
    signingSecretsResolved,
    toWorkerAndroidSigning,
    toWorkerGpgSigning,
    iosSigningToolPathFrom,
    toWorkerIosSigning,
    toWorkerWindowsSigning,
} from "./GameBuildManager";

// A run that fails words its download hints in Studio's language, which asks whether this launch is
// a command-line build or check and then reads the stored interface language. Every manager below
// that can fail a run answers both, or the failure path throws after the test has finished.
const answersLanguageQuestions = {
    getCommandLineBuild: () => false,
    getCommandLineCheck: () => false,
    globalState: { get: () => "en" },
};

// The fail-fast tests below reach run()'s console emission before throwing;
// keep it away from the window plumbing.
vi.mock("../../utils/workspaceConsole", () => ({
    emitWorkspaceConsoleLog: () => undefined,
}));

// The real file system, except that an entry named `held-*` refuses to be removed - the way a codec
// image this process has loaded refuses on Windows. Only the codec scratch tests name one.
vi.mock("../../../../utils/unpatchedFs", async () => {
    const real = await vi.importActual<typeof import("fs")>("fs");
    const promises = {
        ...real.promises,
        rm: async (target: string, options?: Parameters<typeof real.promises.rm>[1]) => {
            if ((target.split(/[\\/]/).pop() ?? "").startsWith("held-")) {
                throw Object.assign(new Error(`EBUSY: resource busy or locked, rm '${target}'`), { code: "EBUSY" });
            }
            return real.promises.rm(target, options);
        },
    };
    return { unpatchedFs: real, unpatchedFsPromises: promises };
});

describe("deriveGameAppId", () => {
    it("uses a reverse-domain identifier verbatim", () => {
        expect(deriveGameAppId("com.studio.my-game", "My Game")).toBe("com.studio.my-game");
    });

    it("falls back to a namespaced id for non-domain identifiers", () => {
        expect(deriveGameAppId("My Game!!", "My Game")).toBe("com.narraleaf.games.my-game");
    });

    it("derives from the project name when no identifier is given", () => {
        expect(deriveGameAppId(undefined, "Épica 冒険")).toBe("com.narraleaf.games.epica-mou-xian");
    });

    it("keeps a safe trailing segment for punctuation-only names", () => {
        expect(deriveGameAppId("***", "***")).toBe("com.narraleaf.games.project");
    });
});

describe("isDesktopTarget", () => {
    it("claims desktop platforms only - not web, not mobile", () => {
        // Type-predicate bodies are unchecked by TypeScript; this pins the
        // classification so a revert to `platform !== "web"` fails a test
        // instead of silently routing mobile targets into electron-builder.
        const formats = { formats: [] };
        expect(isDesktopTarget({ platform: "windows", ...formats })).toBe(true);
        expect(isDesktopTarget({ platform: "macos", ...formats })).toBe(true);
        expect(isDesktopTarget({ platform: "linux", ...formats })).toBe(true);
        expect(isDesktopTarget({ platform: "web", ...formats })).toBe(false);
        expect(isDesktopTarget({ platform: "player", ...formats })).toBe(false);
        expect(isDesktopTarget({ platform: "android", ...formats })).toBe(false);
        expect(isDesktopTarget({ platform: "ios", ...formats })).toBe(false);
    });
});

describe("isMobileTarget", () => {
    it("claims mobile platforms only - not web, not desktop", () => {
        // Same reasoning as isDesktopTarget: a type-predicate body is unchecked,
        // and this one decides whether a target reaches the repack at all.
        const formats = { formats: [] };
        expect(isMobileTarget({ platform: "android", ...formats })).toBe(true);
        expect(isMobileTarget({ platform: "ios", ...formats })).toBe(true);
        expect(isMobileTarget({ platform: "web", ...formats })).toBe(false);
        expect(isMobileTarget({ platform: "windows", ...formats })).toBe(false);
        expect(isMobileTarget({ platform: "macos", ...formats })).toBe(false);
        expect(isMobileTarget({ platform: "linux", ...formats })).toBe(false);
    });
});

/**
 * What the repack job's `android.outputs` holds for each selection. This is the
 * whole difference between "Android builds an APK" and "Android builds the two
 * packages the author asked for", and the names have to match what the artifact
 * preview promised - so they are asserted literally rather than through the
 * helper that produced them.
 */
describe("androidOutputNames", () => {
    it("names only the packages the target selected", () => {
        expect(androidOutputNames(["apk"], "MyGame", "1.2.0"))
            .toEqual({ apk: "MyGame-1.2.0-android.apk" });
        expect(androidOutputNames(["aab"], "MyGame", "1.2.0"))
            .toEqual({ aab: "MyGame-1.2.0-android.aab" });
    });

    it("carries both when both were selected, off the one repack", () => {
        expect(androidOutputNames(["apk", "aab"], "MyGame", "1.2.0")).toEqual({
            apk: "MyGame-1.2.0-android.apk",
            aab: "MyGame-1.2.0-android.aab",
        });
    });

    it("ignores a format Android does not emit, leaving nothing to write", () => {
        // Not a shape the dialog can send, but a stored selection or a non-UI
        // caller can. Answering "nothing" is what lets buildMobileJob refuse it
        // out loud instead of packing the payload and writing no file.
        expect(androidOutputNames(["zip"], "MyGame", "1.2.0")).toEqual({});
    });
});

describe("androidLacksPlayPackage", () => {
    it("is true only for an Android target building an APK and no AAB", () => {
        expect(androidLacksPlayPackage([{ platform: "android", formats: ["apk"] }])).toBe(true);
        expect(androidLacksPlayPackage([{ platform: "android", formats: ["apk", "aab"] }])).toBe(false);
        expect(androidLacksPlayPackage([{ platform: "android", formats: ["aab"] }])).toBe(false);
    });

    it("is false when nothing is building for Android at all", () => {
        // The warning is about the Android artifact; an iOS or desktop build has
        // no opinion about Google Play.
        expect(androidLacksPlayPackage([{ platform: "ios", formats: ["ipa"] }])).toBe(false);
        expect(androidLacksPlayPackage([])).toBe(false);
    });
});

describe("GameBuildManager.start fail-fast guards", () => {
    const makeManager = () => new GameBuildManager({
        logger: { error: () => undefined },
        // A trusting ledger: these cases are about what the manager does once it is allowed to
        // start, not about who may start it. The refusal has its own tests.
        projectTrustManager: { isTrusted: () => true },
        getProjectSessionLockManager: () => ({ heldElsewhere: () => null }),
        hasExperimentalCondition: () => false,
        ...answersLanguageQuestions,
    } as unknown as ConstructorParameters<typeof GameBuildManager>[0]);
    const entry = {} as GameRuntimeLaunchEntry;

    it("fails loudly for a platform outside the union", async () => {
        // Regression: with the explicit desktop/mobile/web partitions, an
        // unknown platform matches none of them - without this guard the
        // build would end "done" with zero artifacts.
        const manager = makeManager();
        const projectPath = path.join("/nonexistent", "unknown-platform-project");
        manager.start(projectPath, entry, {
            targets: [{ platform: "banana" as never, formats: ["zip"] }],
        });
        await vi.waitFor(() => {
            expect(manager.getStatus(projectPath).status).toBe("error");
        });
        expect(manager.getStatus(projectPath).error).toContain("banana");
    });
});

describe("GameBuildManager.start while the workspace is frozen", () => {
    const makeManager = () => new GameBuildManager({
        logger: { error: () => undefined },
        // A trusting ledger: these cases are about what the manager does once it is allowed to
        // start, not about who may start it. The refusal has its own tests.
        projectTrustManager: { isTrusted: () => true },
        getProjectSessionLockManager: () => ({ heldElsewhere: () => null }),
        hasExperimentalCondition: () => false,
        ...answersLanguageQuestions,
    } as unknown as ConstructorParameters<typeof GameBuildManager>[0]);
    const entry = {} as GameRuntimeLaunchEntry;
    const projectPath = path.join("/nonexistent", "frozen-project");
    // The unknown platform is the marker that the build actually entered run(): it is the first
    // thing run() throws on, and it throws before anything is compiled or spawned.
    const request = { targets: [{ platform: "banana" as never, formats: ["zip" as const] }] };

    afterEach(() => {
        forgetWorkspaceFreeze(projectPath);
    });

    it("refuses, naming the revision the author is reading", () => {
        // The Build control is already disabled while frozen; this is the same refusal for the
        // callers a disabled button does not reach - a keybinding, a plugin, a second window.
        reportWorkspaceFreeze(projectPath, "revision");
        const manager = makeManager();
        const snapshot = manager.start(projectPath, entry, request);

        expect(snapshot.status).toBe("error");
        expect(snapshot.error).toContain("Leave the revision");
        // Refused before run(): had it started, this is what it would have failed on instead.
        expect(snapshot.error).not.toContain("banana");
        // And the dialog, which polls, sees the same reason rather than an idle build.
        expect(manager.getStatus(projectPath).error).toBe(snapshot.error);
    });

    it("refuses a hand-frozen workspace with the remedy that fits it", () => {
        reportWorkspaceFreeze(projectPath, "manual");
        const snapshot = makeManager().start(projectPath, entry, request);

        expect(snapshot.status).toBe("error");
        expect(snapshot.error).toContain("Unfreeze the workspace");
    });

    it("builds again once the workspace is thawed", async () => {
        reportWorkspaceFreeze(projectPath, "revision");
        reportWorkspaceFreeze(projectPath, null);
        const manager = makeManager();
        const snapshot = manager.start(projectPath, entry, request);

        // Started, not refused - the freeze record defaults to allowing and a thaw restores that.
        expect(snapshot.status).toBe("preparing");
        await vi.waitFor(() => {
            expect(manager.getStatus(projectPath).error).toContain("banana");
        });
    });

    it("builds during a live session, which is the one freeze that guards nothing here", async () => {
        // The refusal is about the author reading something other than their working tree. In a
        // session the working tree is exactly what everybody is looking at, so there is nothing to
        // be inconsistent with - and taking the build away for the length of a session would cost a
        // collaborator the ability to run the game at all.
        reportWorkspaceFreeze(projectPath, "live-session");
        const manager = makeManager();
        const snapshot = manager.start(projectPath, entry, request);

        expect(snapshot.status).toBe("preparing");
        await vi.waitFor(() => {
            expect(manager.getStatus(projectPath).error).toContain("banana");
        });
    });
});

describe("gameFusesForPlatform", () => {
    it("hardens every platform against node/inspector abuse", () => {
        for (const platform of ["windows", "macos", "linux"] as const) {
            const fuses = gameFusesForPlatform(platform, false);
            expect(fuses.runAsNode).toBe(false);
            expect(fuses.enableNodeOptionsEnvironmentVariable).toBe(false);
            expect(fuses.enableNodeCliInspectArguments).toBe(false);
            expect(fuses.onlyLoadAppFromAsar).toBe(true);
            expect(fuses.grantFileProtocolExtraPrivileges).toBe(false);
        }
    });

    it("leaves cookie encryption off to avoid a first-launch keychain prompt", () => {
        for (const platform of ["windows", "macos", "linux"] as const) {
            expect(gameFusesForPlatform(platform, false).enableCookieEncryption).toBe(false);
        }
    });

    it("keeps asar integrity off on unsigned builds (downside-only footgun)", () => {
        for (const platform of ["windows", "macos", "linux"] as const) {
            expect(gameFusesForPlatform(platform, false).enableEmbeddedAsarIntegrityValidation).toBe(false);
        }
    });

    it("enables asar integrity once signing is configured, except on Linux", () => {
        expect(gameFusesForPlatform("windows", true).enableEmbeddedAsarIntegrityValidation).toBe(true);
        expect(gameFusesForPlatform("macos", true).enableEmbeddedAsarIntegrityValidation).toBe(true);
        expect(gameFusesForPlatform("linux", true).enableEmbeddedAsarIntegrityValidation).toBe(false);
    });

    /*
     * The experimental debuggable-build condition. Asar integrity hard-quits the app on any
     * post-package mutation of the archive, which is exactly what an artifact made to be inspected
     * cannot carry - and it is the one fuse the condition is allowed to move.
     */
    it("drops asar integrity for a debuggable build, signed or not", () => {
        expect(gameFusesForPlatform("windows", true, true).enableEmbeddedAsarIntegrityValidation).toBe(false);
        expect(gameFusesForPlatform("macos", true, true).enableEmbeddedAsarIntegrityValidation).toBe(false);
    });

    /*
     * Except when the build is protected, where the condition buys nothing: the packaged game
     * refuses a debugging switch however it is marked, and integrity is the thing that makes
     * editing that marker into the archive expensive in the first place.
     */
    it("keeps asar integrity for a protected debuggable build", () => {
        expect(gameFusesForPlatform("windows", true, true, true).enableEmbeddedAsarIntegrityValidation).toBe(true);
        expect(gameFusesForPlatform("macos", true, true, true).enableEmbeddedAsarIntegrityValidation).toBe(true);
        // Still nothing to validate against without a signature, and Linux has no support at all.
        expect(gameFusesForPlatform("windows", false, true, true).enableEmbeddedAsarIntegrityValidation).toBe(false);
        expect(gameFusesForPlatform("linux", true, true, true).enableEmbeddedAsarIntegrityValidation).toBe(false);
    });

    it("keeps every other fuse where it was for a debuggable build", () => {
        for (const platform of ["windows", "macos", "linux"] as const) {
            const debuggable = gameFusesForPlatform(platform, true, true);
            expect(debuggable.runAsNode).toBe(false);
            expect(debuggable.enableNodeOptionsEnvironmentVariable).toBe(false);
            expect(debuggable.enableNodeCliInspectArguments).toBe(false);
            expect(debuggable.onlyLoadAppFromAsar).toBe(true);
            expect(debuggable.grantFileProtocolExtraPrivileges).toBe(false);
        }
    });

    it("only re-signs on macOS", () => {
        expect(gameFusesForPlatform("macos", false).resetAdHocDarwinSignature).toBe(true);
        expect(gameFusesForPlatform("windows", false).resetAdHocDarwinSignature).toBe(false);
        expect(gameFusesForPlatform("linux", false).resetAdHocDarwinSignature).toBe(false);
    });

    /*
     * A `kind: "node"` sidecar starts by running the game's own binary as a Node interpreter, which
     * the runAsNode fuse can refuse. Without this the feature is dead in every packaged build while
     * working perfectly in preview, so the failure never appears until after shipping.
     */
});

/*
 * The fuse that used to follow the build.
 *
 * `ELECTRON_RUN_AS_NODE` turns the game's executable into a general Node interpreter for any script
 * named on its command line - past the main script's guards, and past asar integrity, because
 * nothing loads the app at all. It was open on builds shipping a `kind: "node"` plugin sidecar,
 * which is how those started. They are utility processes now, so no build needs it.
 */
describe("the run-as-node fuse", () => {
    it("is off on every platform, signed or not, debuggable or not", () => {
        for (const platform of ["windows", "macos", "linux"] as const) {
            for (const signed of [true, false]) {
                for (const debuggable of [true, false]) {
                    expect(gameFusesForPlatform(platform, signed, debuggable).runAsNode).toBe(false);
                }
            }
        }
    });
});

describe("resolveElectronDistDirForApp", () => {
    it("uses the embedded preview runner when packaged", () => {
        const app = {
            isPackaged: () => true,
            resolveResource: (rel: string) => path.join("/resources", rel),
        };
        expect(resolveElectronDistDirForApp(app)).toBe(path.join("/resources", "preview-runner", "dist"));
    });

    it("walks up from the running darwin binary in development", () => {
        const app = { isPackaged: () => false, resolveResource: (rel: string) => rel };
        const original = process.platform;
        Object.defineProperty(process, "platform", { value: "darwin" });
        try {
            // Resolved, because the walk is `path.resolve` and `path` is the host's: on a Windows
            // host the same four steps up come back with the drive letter in front.
            expect(resolveElectronDistDirForApp(app, "/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"))
                .toBe(path.resolve("/repo/node_modules/electron/dist"));
        } finally {
            Object.defineProperty(process, "platform", { value: original });
        }
    });
});

/*
 * electron-builder copies whatever directory it is handed as `electronDist` and never looks at the
 * architecture inside it, so this predicate is the only thing standing between an arm64 host and an
 * "x64" game that is an arm64 program.
 */
describe("hostElectronServesTarget", () => {
    it("serves only the target that matches the host in platform and arch", () => {
        expect(hostElectronServesTarget({ platform: "windows", arch: "x64" }, "windows", "x64")).toBe(true);
        expect(hostElectronServesTarget({ platform: "macos", arch: "arm64" }, "macos", "arm64")).toBe(true);
    });

    it("sends every other arch of the host platform to a download", () => {
        expect(hostElectronServesTarget({ platform: "windows", arch: "arm64" }, "windows", "x64")).toBe(false);
        expect(hostElectronServesTarget({ platform: "macos", arch: "x64" }, "macos", "arm64")).toBe(false);
        expect(hostElectronServesTarget({ platform: "linux", arch: "arm64" }, "linux", "x64")).toBe(false);
    });

    it("never serves a universal macOS build, which no single installation can be", () => {
        expect(hostElectronServesTarget({ platform: "macos", arch: "universal" }, "macos", "arm64")).toBe(false);
        expect(hostElectronServesTarget({ platform: "macos", arch: "universal" }, "macos", "x64")).toBe(false);
    });

    it("never serves another platform", () => {
        expect(hostElectronServesTarget({ platform: "windows", arch: "arm64" }, "macos", "arm64")).toBe(false);
        expect(hostElectronServesTarget({ platform: "linux", arch: "x64" }, "windows", "x64")).toBe(false);
    });
});

/*
 * What a build says, and refuses, about the Electron it is about to download - before it compiles
 * anything. The worker decides again when it fetches; this is the early answer.
 */
describe("planElectronDownloads", () => {
    const version = "99.1.2";
    const checksums = Object.fromEntries(
        ["win32-arm64", "linux-x64", "darwin-x64", "darwin-arm64"]
            .map(key => [`electron-v${version}-${key}.zip`, "a".repeat(64)]),
    );
    const plan = (
        targets: Parameters<typeof planElectronDownloads>[0],
        mirror?: string,
        env: NodeJS.ProcessEnv = {},
    ) => planElectronDownloads(targets, "windows", mirror, { electronVersion: version, hostArch: "x64", env, checksums });

    it("downloads nothing for the target the host's own Electron serves", () => {
        expect(plan([{ platform: "windows", arch: "x64" }])).toBeNull();
        // A refused mirror is not this build's concern when nothing would be fetched from it.
        expect(plan([{ platform: "windows", arch: "x64" }], "http://mirror.example/electron/")).toBeNull();
    });

    it("names the targets that download and the address they download from", () => {
        expect(plan([
            { platform: "windows", arch: "x64" },
            { platform: "windows", arch: "arm64" },
            { platform: "macos", arch: "universal" },
        ])).toEqual({
            targets: ["windows arm64", "macos universal"],
            address: `https://github.com/electron/electron/releases/download/v${version}/`,
            source: { kind: "official" },
        });
        expect(plan([{ platform: "linux", arch: "x64" }], "https://mirror.example/electron/")).toEqual({
            targets: ["linux x64"],
            address: `https://mirror.example/electron/v${version}/`,
            source: { kind: "setting" },
        });
    });

    it("refuses a mirror that is not https before anything is built", () => {
        expect(() => plan([{ platform: "linux", arch: "x64" }], "http://mirror.example/electron/"))
            .toThrow(/is not an https address/);
        expect(() => plan([{ platform: "linux", arch: "x64" }], undefined, { ELECTRON_MIRROR: "http://env.example/" }))
            .toThrow(/ELECTRON_MIRROR environment variable\) is not an https address/);
    });

    it("refuses a target whose archive this Studio carries no checksum for", () => {
        expect(() => plan([{ platform: "linux", arch: "arm64" }]))
            .toThrow(new RegExp(`electron-v${version}-linux-arm64\\.zip is not downloaded`));
    });
});

describe("hasSigningIdentityForPlatform", () => {
    const windowsPfx = {
        kind: "windows-pfx",
        id: "cred-win",
        file: "/vault/file-cert.pfx",
        password: "hunter2",
    } as const;

    it("earns the asar-integrity fuse only where a real signature seals it", () => {
        expect(hasSigningIdentityForPlatform("windows", { windows: windowsPfx })).toBe(true);
        expect(gameFusesForPlatform("windows", hasSigningIdentityForPlatform("windows", { windows: windowsPfx })))
            .toMatchObject({ enableEmbeddedAsarIntegrityValidation: true });
    });

    it("stays false for a platform this build did not sign", () => {
        expect(hasSigningIdentityForPlatform("windows", {})).toBe(false);
    });

    it("stays false on macOS and Linux even when other platforms are signed", () => {
        // macOS signing needs Apple tooling on a Mac (a separate batch), and a
        // Linux artifact's GPG signature is distribution integrity, not an
        // OS-enforced signature over the binary.
        const signing = { windows: windowsPfx, linux: { kind: "linux-gpg", id: "cred-gpg", keyId: "ABCD" } } as const;
        expect(hasSigningIdentityForPlatform("macos", signing)).toBe(false);
        expect(hasSigningIdentityForPlatform("linux", signing)).toBe(false);
    });
});

describe("signingSecretsResolved", () => {
    it("accepts material whose passwords all came back", () => {
        expect(signingSecretsResolved({ kind: "windows-pfx", id: "a", file: "/f.pfx", password: "pw" })).toBe(true);
        expect(signingSecretsResolved({
            kind: "android-keystore", id: "a", file: "/k.p12", alias: "release", storePassword: "s", keyPassword: "k",
        })).toBe(true);
    });

    it("rejects material with an unsealed password", () => {
        // null means the keyring refused, never that the password is empty -
        // continuing would carry a null into the worker and fail illegibly.
        expect(signingSecretsResolved({ kind: "windows-pfx", id: "a", file: "/f.pfx", password: null })).toBe(false);
        expect(signingSecretsResolved({
            kind: "android-keystore", id: "a", file: "/k.p12", alias: "release", storePassword: "s", keyPassword: null,
        })).toBe(false);
        expect(signingSecretsResolved({
            kind: "ios-apple", id: "a", p12File: "/i.p12", provisioningProfileFile: "/p.mp", p12Password: null,
        })).toBe(false);
    });

    it("passes the kinds that hold no secret at all", () => {
        expect(signingSecretsResolved({ kind: "windows-store", id: "a", sha1: "AA" })).toBe(true);
        expect(signingSecretsResolved({
            kind: "windows-azure",
            id: "a",
            endpoint: "https://eus.codesigning.azure.net",
            codeSigningAccountName: "acct",
            certificateProfileName: "profile",
            publisherName: "Studio",
        })).toBe(true);
        expect(signingSecretsResolved({ kind: "linux-gpg", id: "a", keyId: "ABCD" })).toBe(true);
    });
});

describe("signing material mapped for the worker", () => {
    it("maps a PFX onto electron-builder's signtool options", () => {
        expect(toWorkerWindowsSigning({ kind: "windows-pfx", id: "a", file: "/vault/cert.pfx", password: "pw" }))
            .toEqual({ source: "pfx", certificateFile: "/vault/cert.pfx", certificatePassword: "pw" });
    });

    it("carries a resolved signtool path when the host has one", () => {
        const mapped = toWorkerWindowsSigning(
            { kind: "windows-pfx", id: "a", file: "/vault/cert.pfx", password: "pw" },
            { signtoolPath: "C:/Windows Kits/signtool.exe" },
        );
        expect(mapped).toMatchObject({ signtoolPath: "C:/Windows Kits/signtool.exe" });
    });

    it("maps a certificate-store credential onto whichever selector it carries", () => {
        expect(toWorkerWindowsSigning({ kind: "windows-store", id: "a", subjectName: "Studio Ltd" }))
            .toEqual({ source: "certificate-store", certificateSubjectName: "Studio Ltd" });
        expect(toWorkerWindowsSigning({ kind: "windows-store", id: "a", sha1: "DEADBEEF" }))
            .toEqual({ source: "certificate-store", certificateSha1: "DEADBEEF" });
    });

    it("maps Azure without inventing Entra credentials", () => {
        // The Azure tooling reads those from the host environment; Studio holds
        // none of them, and the worker must not look for any.
        expect(toWorkerWindowsSigning({
            kind: "windows-azure",
            id: "a",
            endpoint: "https://eus.codesigning.azure.net",
            codeSigningAccountName: "acct",
            certificateProfileName: "profile",
            publisherName: "Studio Ltd",
        })).toEqual({
            source: "azure",
            endpoint: "https://eus.codesigning.azure.net",
            codeSigningAccountName: "acct",
            certificateProfileName: "profile",
            publisherName: "Studio Ltd",
        });
    });

    it("refuses a Windows mapping for a credential of another platform, or an unsealed one", () => {
        expect(toWorkerWindowsSigning({ kind: "linux-gpg", id: "a", keyId: "ABCD" })).toBeNull();
        expect(toWorkerWindowsSigning({ kind: "windows-pfx", id: "a", file: "/c.pfx", password: null })).toBeNull();
    });

    it("maps gpg to a key id and nothing more", () => {
        // The private key stays in the host's gpg-agent; there is deliberately
        // no secret to pass here.
        expect(toWorkerGpgSigning({ kind: "linux-gpg", id: "a", keyId: "ABCD1234" }))
            .toEqual({ keyId: "ABCD1234" });
        expect(toWorkerGpgSigning({ kind: "linux-gpg", id: "a", keyId: "ABCD", gpgPath: "/usr/bin/gpg" }))
            .toEqual({ keyId: "ABCD", gpgPath: "/usr/bin/gpg" });
        expect(toWorkerGpgSigning({ kind: "windows-pfx", id: "a", file: "/c.pfx", password: "pw" })).toBeNull();
    });

    it("hands the Android keystore over unopened, with both passwords", () => {
        expect(toWorkerAndroidSigning({
            kind: "android-keystore",
            id: "a",
            file: "/vault/release.p12",
            alias: "release",
            storePassword: "store",
            keyPassword: "key",
        })).toEqual({
            keystoreFile: "/vault/release.p12",
            alias: "release",
            storePassword: "store",
            keyPassword: "key",
        });
        expect(toWorkerAndroidSigning({
            kind: "android-keystore",
            id: "a",
            file: "/vault/release.p12",
            alias: "release",
            storePassword: null,
            keyPassword: "key",
        })).toBeNull();
    });

    it("maps the Apple identity with the profile that gets embedded", () => {
        expect(toWorkerIosSigning({
            kind: "ios-apple",
            id: "a",
            p12File: "/vault/apple.p12",
            provisioningProfileFile: "/vault/app.mobileprovision",
            p12Password: "pw",
        }, "/resources/codesign/win32/zsign.exe")).toEqual({
            p12File: "/vault/apple.p12",
            p12Password: "pw",
            provisioningProfileFile: "/vault/app.mobileprovision",
            toolPath: "/resources/codesign/win32/zsign.exe",
        });
        expect(toWorkerIosSigning({
            kind: "ios-apple",
            id: "a",
            p12File: "/vault/apple.p12",
            provisioningProfileFile: "/vault/app.mobileprovision",
            p12Password: null,
        }, "/resources/codesign/win32/zsign.exe")).toBeNull();
    });
});

describe("iosSigningToolPathFrom", () => {
    it("hands over the path of a staged tool", () => {
        expect(iosSigningToolPathFrom({ available: true, path: "C:/app/resources/codesign/win32/zsign.exe" }))
            .toBe("C:/app/resources/codesign/win32/zsign.exe");
    });

    // The alternative would be an .ipa that installs on nothing, with nothing in
    // the log to say why - so this must be an error, not a silent downgrade.
    it("fails the build when the tool is missing, quoting the reason", () => {
        expect(() => iosSigningToolPathFrom({
            available: false,
            reason: "not-staged",
            detail: "the bundled iOS signing tool is missing",
            searched: ["/nowhere/zsign"],
        })).toThrow(/the bundled iOS signing tool is missing/);
    });

    it("says so when the host has no build of the tool at all", () => {
        expect(() => iosSigningToolPathFrom({
            available: false,
            reason: "host-unsupported",
            detail: "there is no build of it for this machine",
            searched: [],
        })).toThrow(/no build of it for this machine/);
    });
});

/**
 * The codec images a run's compiles leave beside their app dirs, inside the author's project.
 *
 * Driven through the session plumbing rather than a whole build: what is being pinned is the
 * decision at the end of a run - gone after a success, kept after a failure - and a real build to
 * reach it would need a toolchain and a packager.
 */
describe("the codec images a run leaves in the project", () => {
    type Plumbing = {
        noteCodecScratch(session: unknown, artifact: { codecImageDir: string }): void;
        finishSession(session: unknown, snapshot: GameBuildStateSnapshot): Promise<void>;
        failSession(session: unknown, message: string): void;
    };
    const makeManager = () => new GameBuildManager({
        logger: { error: () => undefined, warn: () => undefined },
        ...answersLanguageQuestions,
    } as unknown as ConstructorParameters<typeof GameBuildManager>[0]) as unknown as Plumbing;
    const makeSession = (projectPath: string) => ({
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

    let projectPath = "";
    /** One output root's images, written the way a compile leaves them. */
    const seedImages = async (root: string): Promise<string> => {
        const dir = path.join(projectPath, ".nlstudio", "build", root, "codec-images");
        await fs.mkdir(path.join(dir, "win32-x64"), { recursive: true });
        await fs.writeFile(path.join(dir, "win32-x64", "bindings.node"), "image");
        await fs.mkdir(path.join(dir, "nlc-1-abc"), { recursive: true });
        await fs.writeFile(path.join(dir, "nlc-1-abc", "bindings.node"), "scratch");
        return dir;
    };
    const exists = (target: string) => fs.access(target).then(() => true, () => false);

    beforeEach(async () => {
        projectPath = await fs.mkdtemp(path.join(os.tmpdir(), "nls-codec-scratch-"));
    });
    afterEach(async () => {
        await fs.rm(projectPath, { recursive: true, force: true });
    });

    it("removes every root's images once the run has succeeded, and nothing else", async () => {
        const manager = makeManager();
        const session = makeSession(projectPath);
        const staging = await seedImages("staging");
        const dlc = await seedImages(path.join("dlc", "side"));
        const appDir = path.join(projectPath, ".nlstudio", "build", "staging", "app");
        await fs.mkdir(appDir, { recursive: true });
        manager.noteCodecScratch(session, { codecImageDir: staging });
        manager.noteCodecScratch(session, { codecImageDir: dlc });
        // A second compile into the same root names the same directory once.
        manager.noteCodecScratch(session, { codecImageDir: staging });

        await manager.finishSession(session, {
            status: "done",
            progress: null,
            startedAt: 1,
            finishedAt: 2,
            platforms: ["windows"],
            artifacts: [],
        });

        expect(await exists(staging)).toBe(false);
        expect(await exists(dlc)).toBe(false);
        // The payload the packager read is not scratch and stays where it was.
        expect(await exists(appDir)).toBe(true);
    });

    it("keeps them when the run fails, for whoever looks into why", async () => {
        const manager = makeManager();
        const session = makeSession(projectPath);
        const staging = await seedImages("staging");
        manager.noteCodecScratch(session, { codecImageDir: staging });

        manager.failSession(session, "packaging failed");
        // The failure path writes its record without waiting; let it land before looking.
        await vi.waitFor(async () => {
            expect(await exists(path.join(projectPath, ".nlstudio", "build", "last-run.json"))).toBe(true);
        });

        expect(await exists(path.join(staging, "win32-x64", "bindings.node"))).toBe(true);
        expect(await exists(path.join(staging, "nlc-1-abc", "bindings.node"))).toBe(true);
    });

    it("removes what it can when one entry is held, and leaves that one for a later run", async () => {
        const warn = vi.fn();
        const manager = new GameBuildManager({
            logger: { error: () => undefined, warn },
        } as unknown as ConstructorParameters<typeof GameBuildManager>[0]) as unknown as Plumbing;
        const session = makeSession(projectPath);
        const patch = await seedImages("patch");
        // The codec a patch is sealed with, still loaded by this process.
        await fs.mkdir(path.join(patch, "held-nlc-2-def"), { recursive: true });
        await fs.writeFile(path.join(patch, "held-nlc-2-def", "bindings.node"), "loaded");
        manager.noteCodecScratch(session, { codecImageDir: patch });

        await manager.finishSession(session, {
            status: "done",
            progress: null,
            startedAt: 1,
            finishedAt: 2,
            platforms: [],
            artifacts: [],
        });

        expect(await exists(path.join(patch, "win32-x64"))).toBe(false);
        expect(await exists(path.join(patch, "nlc-1-abc"))).toBe(false);
        expect(await exists(path.join(patch, "held-nlc-2-def", "bindings.node"))).toBe(true);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("held-nlc-2-def"));
    });

    it("is satisfied by a root whose compile needed no images", async () => {
        const manager = makeManager();
        const session = makeSession(projectPath);
        manager.noteCodecScratch(session, {
            codecImageDir: path.join(projectPath, ".nlstudio", "build", "staging-web", "codec-images"),
        });

        await expect(manager.finishSession(session, {
            status: "done",
            progress: null,
            startedAt: 1,
            finishedAt: 2,
            platforms: ["web"],
            artifacts: [],
        })).resolves.toBeUndefined();
    });
});
