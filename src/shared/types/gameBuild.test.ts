import { describe, expect, it } from "vitest";
import {
    assetCompressionDidSomething,
    assetCompressionSavedBytes,
    GAME_BUILD_ARCHS_BY_PLATFORM,
    GAME_BUILD_FORMATS_BY_PLATFORM,
    defaultGameBuildArch,
    deriveAndroidVersionCode,
    deriveGameAppId,
    deriveIosBundleVersion,
    gameBuildArtifactBaseName,
    gameBuildArtifactNamePattern,
    hostCanBuildTarget,
    hostBuildableFormats,
    hostCanBuildFormat,
    hostPackagesWithoutPlatformTools,
    desktopArtifactFileName,
    iosAppDirectoryName,
    isDesktopBuildPlatform,
    isMobileBuildPlatform,
    mobileExportFileName,
    normalizeAndroidPackageName,
    normalizeGameBuildArch,
    normalizeIosBundleId,
    predictGameBuildArtifacts,
    predictArtifactCompanions,
    webExportZipName,
    type GameBuildPlatform,
} from "./gameBuild";

describe("deriveGameAppId", () => {
    it("namespaces an identifier that is not reverse-domain", () => {
        // Regression: the dialog once mirrored this rule without the
        // reverse-domain test and displayed a bare "demo" as the shipped app id.
        expect(deriveGameAppId("demo", "Demo")).toBe("com.narraleaf.games.demo");
    });

    it("uses a reverse-domain identifier verbatim", () => {
        expect(deriveGameAppId("com.studio.my-game", "My Game")).toBe("com.studio.my-game");
    });
});

/**
 * These names are a promise the build dialog makes to the user, so they are
 * pinned against electron-builder's actual macro expansion (macroExpander.ts +
 * builder-util's getArtifactArchName) rather than against what looks plausible.
 */
describe("predictArtifactCompanions", () => {
    const predict = (formats: ("dir" | "zip" | "nsis")[], signed = false) => predictArtifactCompanions(predictGameBuildArtifacts({
        artifactBaseName: "MyGame",
        version: "1.2.0",
        targets: [{ platform: "windows", formats }],
    }), { signed });

    it("expects the checksum file wherever the build writes a file to check", () => {
        expect(predict(["zip"])).toEqual(["SHA256SUMS"]);
        expect(predict(["dir", "zip"])).toEqual(["SHA256SUMS"]);
    });

    it("expects a signature for every file, the checksum file included, when the project signs with GPG", () => {
        expect(predict(["dir", "zip", "nsis"], true)).toEqual([
            "SHA256SUMS",
            "MyGame-1.2.0-win-x64.zip.asc",
            "MyGame-1.2.0-win-x64.exe.asc",
            "SHA256SUMS.asc",
        ]);
    });

    it("expects none from a build of folders alone, or of nothing", () => {
        expect(predict(["dir"], true)).toEqual([]);
        expect(predict([], true)).toEqual([]);
    });
});

describe("predictGameBuildArtifacts", () => {
    const base = { artifactBaseName: "MyGame", version: "1.2.0" };

    it("names installers and archives with the os and arch macros", () => {
        const predicted = predictGameBuildArtifacts({
            ...base,
            targets: [{ platform: "macos", formats: ["dmg", "zip"], arch: "arm64" }],
        });
        expect(predicted.map(a => a.name)).toEqual([
            "MyGame-1.2.0-mac-arm64.dmg",
            "MyGame-1.2.0-mac-arm64.zip",
        ]);
    });

    it("names the Player package without an os or arch token", () => {
        const [predicted] = predictGameBuildArtifacts({
            ...base,
            targets: [{ platform: "player", formats: ["nlgame"] }],
        });
        expect(predicted.name).toBe("MyGame-1.2.0.nlgame");
        expect(predicted.kind).toBe("file");
    });

    it("uses win, not windows, as the os token", () => {
        const [predicted] = predictGameBuildArtifacts({
            ...base,
            targets: [{ platform: "windows", formats: ["nsis"], arch: "x64" }],
        });
        expect(predicted.name).toBe("MyGame-1.2.0-win-x64.exe");
    });

    it("renames x64 to x86_64 for AppImage only", () => {
        const predicted = predictGameBuildArtifacts({
            ...base,
            targets: [{ platform: "linux", formats: ["appimage", "zip"], arch: "x64" }],
        });
        // builder-util's getArtifactArchName special-cases AppImage; the sibling
        // zip from the same target keeps the plain arch.
        expect(predicted.map(a => a.name)).toEqual([
            "MyGame-1.2.0-linux-x86_64.AppImage",
            "MyGame-1.2.0-linux-x64.zip",
        ]);
    });

    it("keeps arm64 verbatim for AppImage", () => {
        const [predicted] = predictGameBuildArtifacts({
            ...base,
            targets: [{ platform: "linux", formats: ["appimage"], arch: "arm64" }],
        });
        expect(predicted.name).toBe("MyGame-1.2.0-linux-arm64.AppImage");
    });

    it("names unpacked folders with an arch suffix only when not x64", () => {
        const predicted = predictGameBuildArtifacts({
            ...base,
            targets: [
                { platform: "macos", formats: ["dir"], arch: "x64" },
                { platform: "macos", formats: ["dir"], arch: "arm64" },
                { platform: "macos", formats: ["dir"], arch: "universal" },
                { platform: "windows", formats: ["dir"], arch: "x64" },
                { platform: "windows", formats: ["dir"], arch: "arm64" },
                { platform: "linux", formats: ["dir"], arch: "x64" },
            ],
        });
        expect(predicted.map(a => a.name)).toEqual([
            "mac",
            "mac-arm64",
            "mac-universal",
            "win-unpacked",
            "win-arm64-unpacked",
            "linux-unpacked",
        ]);
        expect(predicted.every(a => a.kind === "folder")).toBe(true);
    });

    it("names the web export from the version, with no arch", () => {
        const predicted = predictGameBuildArtifacts({
            ...base,
            targets: [{ platform: "web", formats: ["zip", "dir"] }],
        });
        expect(predicted).toEqual([
            { name: "MyGame-1.2.0-web.zip", kind: "file", platform: "web", format: "zip" },
            { name: "MyGame-1.2.0-web", kind: "folder", platform: "web", format: "dir" },
        ]);
    });

    it("names mobile packages from the version, with no arch", () => {
        // Regression for the desktop fall-through: before the platform union
        // grew, everything that wasn't "web" was cast to desktop, and a mobile
        // target would have crashed in the arch lookup here.
        const predicted = predictGameBuildArtifacts({
            ...base,
            targets: [
                { platform: "android", formats: ["apk"] },
                { platform: "ios", formats: ["ipa"] },
            ],
        });
        expect(predicted).toEqual([
            { name: "MyGame-1.2.0-android.apk", kind: "file", platform: "android", format: "apk" },
            { name: "MyGame-1.2.0-ios.ipa", kind: "file", platform: "ios", format: "ipa" },
        ]);
    });

    it("predicts the AAB alone when that is all the Android target asked for", () => {
        expect(predictGameBuildArtifacts({ ...base, targets: [{ platform: "android", formats: ["aab"] }] }))
            .toEqual([
                { name: "MyGame-1.2.0-android.aab", kind: "file", platform: "android", format: "aab" },
            ]);
    });

    it("predicts the editable project as a folder beside the Android packages", () => {
        expect(predictGameBuildArtifacts({ ...base, targets: [{ platform: "android", formats: ["apk", "android-project"] }] }))
            .toEqual([
                { name: "MyGame-1.2.0-android.apk", kind: "file", platform: "android", format: "apk" },
                { name: "MyGame-1.2.0-android-project", kind: "folder", platform: "android", format: "android-project" },
            ]);
    });

    it("predicts one artifact per selected format, not one per mobile platform", () => {
        // The shape the AAB batch turned on: Android is one platform emitting
        // two differently-named packages, so a per-platform prediction would
        // have shown one file where the build writes two.
        const predicted = predictGameBuildArtifacts({
            ...base,
            targets: [{ platform: "android", formats: ["apk", "aab"] }],
        });
        expect(predicted).toEqual([
            { name: "MyGame-1.2.0-android.apk", kind: "file", platform: "android", format: "apk" },
            { name: "MyGame-1.2.0-android.aab", kind: "file", platform: "android", format: "aab" },
        ]);
    });

    it("ignores formats a mobile platform does not offer", () => {
        const predicted = predictGameBuildArtifacts({
            ...base,
            targets: [{ platform: "android", formats: ["zip", "apk", "ipa"] }],
        });
        expect(predicted.map(a => a.name)).toEqual(["MyGame-1.2.0-android.apk"]);
    });

    it("predicts a name for every format a mobile platform offers", () => {
        // The offer table and the naming path are two halves that must not
        // drift: a format added to the table with no extension here would be
        // selectable in the dialog and silently missing from the preview.
        for (const platform of ["android", "ios"] as const) {
            const formats = GAME_BUILD_FORMATS_BY_PLATFORM[platform];
            const predicted = predictGameBuildArtifacts({ ...base, targets: [{ platform, formats }] });
            expect(predicted.map(a => a.format)).toEqual(formats);
            expect(predicted.map(a => a.name)).toEqual(
                formats.map(format => format === "android-project"
                    ? "MyGame-1.2.0-android-project"
                    : `MyGame-1.2.0-${platform}.${format}`),
            );
        }
    });

    it("falls back to the platform's first arch when none was chosen", () => {
        const [predicted] = predictGameBuildArtifacts({
            ...base,
            targets: [{ platform: "macos", formats: ["dmg"] }],
        });
        // macOS offers arm64 first.
        expect(predicted.name).toBe("MyGame-1.2.0-mac-arm64.dmg");
    });
});

describe("gameBuildArtifactBaseName", () => {
    it("names a release build from the project alone, exactly as it always did", () => {
        expect(gameBuildArtifactBaseName("My Game", null)).toBe("My-Game");
    });

    it("names a variant's build from the project and the edition", () => {
        // The point of the helper: a variant that overrides nothing used to write the release
        // build's file names, so building both into one folder left one of them.
        expect(gameBuildArtifactBaseName("My Game", "Demo")).toBe("My-Game-Demo");
        expect(gameBuildArtifactBaseName("My Game", null))
            .not.toBe(gameBuildArtifactBaseName("My Game", "Demo"));
    });

    it("sanitizes both halves", () => {
        expect(gameBuildArtifactBaseName("My: Game", "All ages / cut")).toBe("My-Game-All-ages-cut");
    });

    /**
     * Names are spelled the way their author wrote them. They used to go through a transliterator
     * that reads every Han character as Mandarin, which named a Japanese project's installer in
     * pinyin: `Fang-Ke-Hou-Ti-Yan-Ban-1.0.0-win-x64.exe` for 放課後 and its 体験版.
     */
    it("keeps a Japanese project and edition in their own script", () => {
        expect(gameBuildArtifactBaseName("放課後", "体験版")).toBe("放課後-体験版");
        expect(gameBuildArtifactBaseName("放課後のアリス", null)).toBe("放課後のアリス");
    });

    it("keeps a Chinese project in its own script", () => {
        expect(gameBuildArtifactBaseName("你好世界", "试玩版")).toBe("你好世界-试玩版");
    });

    it("keeps a mixed name, separating its words the way a Latin one is", () => {
        expect(gameBuildArtifactBaseName("星の詩 Prologue", "Demo 版")).toBe("星の詩-Prologue-Demo-版");
        // An ideographic space is a space.
        expect(gameBuildArtifactBaseName(`夏の終わり${String.fromCodePoint(0x3000)}第二章`, null)).toBe("夏の終わり-第二章");
    });

    it("names every platform's artifacts from the same spelling the dialog predicts", () => {
        const artifactBaseName = gameBuildArtifactBaseName("放課後", "体験版");
        const predicted = predictGameBuildArtifacts({
            artifactBaseName,
            version: "1.0.0",
            targets: [
                { platform: "windows", formats: ["nsis", "zip"], arch: "x64" },
                { platform: "macos", formats: ["dmg"], arch: "arm64" },
                { platform: "linux", formats: ["appimage"], arch: "x64" },
                { platform: "web", formats: ["zip"] },
                { platform: "android", formats: ["apk", "aab", "android-project"] },
                { platform: "ios", formats: ["ipa"] },
            ],
        });
        expect(predicted.map(artifact => artifact.name)).toEqual([
            "放課後-体験版-1.0.0-win-x64.exe",
            "放課後-体験版-1.0.0-win-x64.zip",
            "放課後-体験版-1.0.0-mac-arm64.dmg",
            "放課後-体験版-1.0.0-linux-x86_64.AppImage",
            "放課後-体験版-1.0.0-web.zip",
            "放課後-体験版-1.0.0-android.apk",
            "放課後-体験版-1.0.0-android.aab",
            "放課後-体験版-1.0.0-android-project",
            "放課後-体験版-1.0.0-ios.ipa",
        ]);
    });
});

describe("iosAppDirectoryName", () => {
    it("keeps an ASCII artifact name, exactly as it always was", () => {
        expect(iosAppDirectoryName("My-Game-Demo", "com.narraleaf.games.my-game")).toBe("My-Game-Demo");
    });

    it("spells any other name from the app id, which the author's identifier gave", () => {
        expect(iosAppDirectoryName("放課後-体験版", "com.narraleaf.games.houkago")).toBe("houkago");
        expect(iosAppDirectoryName("Épica", "com.example.epica")).toBe("epica");
    });
});

describe("deriveGameAppId without an identifier", () => {
    it("still spells the project's name as it always did, because players' save folders follow it", () => {
        // Deliberately the old transliteration, pinyin and all: this is an identity, not a name,
        // and moving it would orphan every save made under it.
        expect(deriveGameAppId(undefined, "放課後")).toBe("com.narraleaf.games.fang-ke-hou");
        expect(deriveGameAppId("", "My Game")).toBe("com.narraleaf.games.my-game");
    });
});

describe("gameBuildArtifactNamePattern", () => {
    it("emits electron-builder macros, not interpolated values", () => {
        expect(gameBuildArtifactNamePattern("MyGame")).toBe("MyGame-${version}-${os}-${arch}.${ext}");
    });

    it("agrees with what the predictor produces", () => {
        // The pattern and the predictor are the two halves that must not drift:
        // expanding the pattern by hand must land on the predicted name.
        const pattern = gameBuildArtifactNamePattern("MyGame");
        const expanded = pattern
            .replace("${version}", "1.2.0")
            .replace("${os}", "win")
            .replace("${arch}", "x64")
            .replace("${ext}", "exe");
        const [predicted] = predictGameBuildArtifacts({
            artifactBaseName: "MyGame",
            version: "1.2.0",
            targets: [{ platform: "windows", formats: ["nsis"], arch: "x64" }],
        });
        expect(predicted.name).toBe(expanded);
    });
});

describe("webExportZipName", () => {
    it("matches the dir name plus .zip", () => {
        expect(webExportZipName("MyGame", "1.2.0")).toBe("MyGame-1.2.0-web.zip");
    });
});

describe("mobileExportFileName", () => {
    it("ends the name in the requested format, not in the platform's one package", () => {
        // Android emits two packages from one target, so the extension has to
        // come from the format; deriving it from the platform (as this did)
        // would have named the .aab ".apk" and overwritten it.
        expect(mobileExportFileName("android", "apk", "MyGame", "1.2.0")).toBe("MyGame-1.2.0-android.apk");
        expect(mobileExportFileName("android", "aab", "MyGame", "1.2.0")).toBe("MyGame-1.2.0-android.aab");
        expect(mobileExportFileName("ios", "ipa", "MyGame", "1.2.0")).toBe("MyGame-1.2.0-ios.ipa");
    });
});

describe("platform membership predicates", () => {
    it("classifies every platform exactly once", () => {
        const all: GameBuildPlatform[] = ["windows", "macos", "linux", "web", "player", "android", "ios"];
        expect(all.filter(isDesktopBuildPlatform)).toEqual(["windows", "macos", "linux"]);
        expect(all.filter(isMobileBuildPlatform)).toEqual(["android", "ios"]);
        // web and player are neither - the old `platform !== "web"` desktop test would
        // have claimed android/ios here.
        expect(all.filter(p => !isDesktopBuildPlatform(p) && !isMobileBuildPlatform(p))).toEqual(["web", "player"]);
    });
});

describe("hostCanBuildTarget", () => {
    const hosts: GameBuildPlatform[] = ["windows", "macos", "linux"];

    it("builds web and mobile targets from every host", () => {
        for (const host of hosts) {
            expect(hostCanBuildTarget(host, "web")).toBe(true);
            expect(hostCanBuildTarget(host, "android")).toBe(true);
            expect(hostCanBuildTarget(host, "ios")).toBe(true);
        }
    });

    it("builds every desktop platform from every desktop host", () => {
        for (const host of hosts) {
            for (const target of ["windows", "macos", "linux"] as const) {
                expect(hostCanBuildTarget(host, target)).toBe(true);
            }
        }
    });
});

describe("hostBuildableFormats", () => {
    it("offers everything on a target's own platform and wherever electron-builder can package it", () => {
        expect(hostBuildableFormats("macos", "macos")).toEqual(["zip", "dmg", "dir"]);
        expect(hostBuildableFormats("macos", "linux")).toEqual(["zip", "appimage", "dir"]);
        expect(hostBuildableFormats("linux", "linux")).toEqual(["zip", "appimage", "dir"]);
        for (const host of ["windows", "macos", "linux"] as const) {
            expect(hostBuildableFormats(host, "windows")).toEqual(["zip", "nsis", "dir"]);
            expect(hostBuildableFormats(host, "web")).toEqual(["zip", "dir"]);
        }
    });

    it("offers archives only where Studio packages without the platform's tools", () => {
        // A folder on the host's file system would lose the bundle's links or the executable's
        // permission bits, and a disk image needs macOS itself.
        expect(hostBuildableFormats("windows", "macos")).toEqual(["zip"]);
        expect(hostBuildableFormats("linux", "macos")).toEqual(["zip"]);
        expect(hostBuildableFormats("windows", "linux")).toEqual(["zip", "appimage"]);
        expect(hostCanBuildFormat("windows", "macos", "dmg")).toBe(false);
        expect(hostCanBuildFormat("windows", "linux", "dir")).toBe(false);
        expect(hostCanBuildFormat("windows", "macos", "zip")).toBe(true);
    });

    it("says which targets Studio packages itself", () => {
        expect(hostPackagesWithoutPlatformTools("windows", "macos")).toBe(true);
        expect(hostPackagesWithoutPlatformTools("linux", "macos")).toBe(true);
        expect(hostPackagesWithoutPlatformTools("windows", "linux")).toBe(true);
        expect(hostPackagesWithoutPlatformTools("macos", "macos")).toBe(false);
        expect(hostPackagesWithoutPlatformTools("macos", "linux")).toBe(false);
        expect(hostPackagesWithoutPlatformTools("linux", "linux")).toBe(false);
        expect(hostPackagesWithoutPlatformTools("macos", "windows")).toBe(false);
    });
});

describe("desktopArtifactFileName", () => {
    it("names archives the way electron-builder does", () => {
        expect(desktopArtifactFileName({ artifactBaseName: "Game", version: "1.2.0", platform: "macos", arch: "arm64", format: "zip" }))
            .toBe("Game-1.2.0-mac-arm64.zip");
        expect(desktopArtifactFileName({ artifactBaseName: "Game", version: "1.2.0", platform: "linux", arch: "x64", format: "zip" }))
            .toBe("Game-1.2.0-linux-x64.zip");
        expect(desktopArtifactFileName({ artifactBaseName: "Game", version: "1.2.0", platform: "linux", arch: "x64", format: "appimage" }))
            .toBe("Game-1.2.0-linux-x86_64.AppImage");
    });
});

describe("deriveAndroidVersionCode", () => {
    it("packs the semver triple into a monotonic integer", () => {
        expect(deriveAndroidVersionCode("1.2.3")).toBe(1_002_003);
        expect(deriveAndroidVersionCode("0.13.0")).toBe(13_000);
        expect(deriveAndroidVersionCode("2099.999.999")).toBe(2_099_999_999);
    });

    it("stays monotonic across successive releases", () => {
        const codes = ["0.9.9", "0.10.0", "1.0.0", "1.0.1", "1.1.0", "2.0.0"]
            .map(v => deriveAndroidVersionCode(v)!);
        expect([...codes].sort((a, b) => a - b)).toEqual(codes);
    });

    it("floors 0.0.0 to 1 (installers reject versionCode 0)", () => {
        expect(deriveAndroidVersionCode("0.0.0")).toBe(1);
    });

    it("ignores the pre-release/build suffix, sharing the release's code", () => {
        expect(deriveAndroidVersionCode("1.2.0-beta.3")).toBe(deriveAndroidVersionCode("1.2.0"));
        expect(deriveAndroidVersionCode("1.2.0+build.7")).toBe(deriveAndroidVersionCode("1.2.0"));
    });

    it("returns null when a component cannot be encoded", () => {
        // The caps are Google Play's versionCode ceiling, adopted deliberately.
        expect(deriveAndroidVersionCode("2100.0.0")).toBeNull();
        expect(deriveAndroidVersionCode("1.1000.0")).toBeNull();
        expect(deriveAndroidVersionCode("1.0.1000")).toBeNull();
    });

    it("returns null for junk instead of guessing", () => {
        expect(deriveAndroidVersionCode("")).toBeNull();
        expect(deriveAndroidVersionCode("1.2")).toBeNull();
        expect(deriveAndroidVersionCode("not-a-version")).toBeNull();
    });
});

describe("normalizeAndroidPackageName", () => {
    it("keeps an already-valid package name unchanged", () => {
        expect(normalizeAndroidPackageName("com.studio.mygame")).toBe("com.studio.mygame");
    });

    it("replaces hyphens and prefixes digit-leading segments", () => {
        // Android is stricter than reverse-domain: deriveGameAppId happily
        // produces both of these shapes.
        expect(normalizeAndroidPackageName("com.studio.my-game")).toBe("com.studio.my_game");
        expect(normalizeAndroidPackageName("com.studio.9lives")).toBe("com.studio.n9lives");
    });

    it("namespaces a single-segment id defensively", () => {
        expect(normalizeAndroidPackageName("game")).toBe("com.narraleaf.games.game");
    });
});

describe("normalizeIosBundleId", () => {
    it("keeps an already-valid bundle id unchanged", () => {
        expect(normalizeIosBundleId("com.studio.my-game")).toBe("com.studio.my-game");
    });

    it("replaces underscores (invalid on iOS, unlike Android)", () => {
        expect(normalizeIosBundleId("com.studio.my_game")).toBe("com.studio.my-game");
    });
});

describe("deriveIosBundleVersion", () => {
    it("passes a plain three-part version through", () => {
        expect(deriveIosBundleVersion("1.2.3")).toBe("1.2.3");
    });

    it("strips the pre-release and build metadata iOS rejects", () => {
        // CFBundleShortVersionString takes digits and dots only; semver's
        // suffixes would make the bundle invalid.
        expect(deriveIosBundleVersion("1.2.0-beta.3")).toBe("1.2.0");
        expect(deriveIosBundleVersion("1.2.0+build.7")).toBe("1.2.0");
        expect(deriveIosBundleVersion("2.0.0-rc.1+exp")).toBe("2.0.0");
    });

    it("falls back for a version it cannot parse", () => {
        expect(deriveIosBundleVersion("not-a-version")).toBe("0.0.0");
    });
});

describe("defaultGameBuildArch", () => {
    it("follows the host arch when packaging for the host platform", () => {
        expect(defaultGameBuildArch("macos", "macos", "arm64")).toBe("arm64");
        expect(defaultGameBuildArch("macos", "macos", "x64")).toBe("x64");
    });

    it("uses x64 for a cross build regardless of host arch", () => {
        expect(defaultGameBuildArch("windows", "macos", "arm64")).toBe("x64");
        expect(defaultGameBuildArch("linux", "windows", "x64")).toBe("x64");
    });

    it("makes a macOS app built off a Mac universal, so it runs on every Mac", () => {
        expect(defaultGameBuildArch("macos", "windows", "x64")).toBe("universal");
        expect(defaultGameBuildArch("macos", "linux", "arm64")).toBe("universal");
    });
});

describe("GAME_BUILD_ARCHS_BY_PLATFORM", () => {
    // This guards against a specific plausible edit, not against a typo.
    //
    // Studio itself is no longer shipped for Intel Macs (no @lore-vcs darwin-x64 backend, no zsign
    // macOS x64 asset, no x86_64 LGPL FFmpeg build). Someone tidying up after that decision could
    // very reasonably read "we dropped Intel Mac" and delete this row too - which would silently
    // strip a large installed base of *players* from every game built with Studio.
    //
    // Host and target are different questions. Nothing in the pipeline needs an Intel Mac to
    // produce an Intel-Mac game: @narraleaf/bindings vendors a prebuilt darwin-x64
    // bindings.node, and electron-builder downloads Electron's x64 runtime. If this assertion is
    // in your way, the answer is not to delete it.
    it("still offers x64 and universal for macOS, because a game's host is not Studio's host", () => {
        expect(GAME_BUILD_ARCHS_BY_PLATFORM.macos).toContain("x64");
        expect(GAME_BUILD_ARCHS_BY_PLATFORM.macos).toContain("universal");
    });

    it("normalizes an explicit macOS x64 choice to itself rather than dropping it", () => {
        expect(normalizeGameBuildArch("macos", "x64")).toBe("x64");
    });
});

describe("normalizeGameBuildArch", () => {
    it("drops an arch the platform does not offer", () => {
        // universal is macOS-only.
        expect(normalizeGameBuildArch("windows", "universal")).toBe("x64");
        expect(normalizeGameBuildArch("macos", "universal")).toBe("universal");
    });

    it("falls back to the first offered arch for junk", () => {
        expect(normalizeGameBuildArch("linux", undefined)).toBe("x64");
        expect(normalizeGameBuildArch("macos", 42)).toBe("arm64");
    });
});

describe("assetCompressionSavedBytes", () => {
    it("adds the re-encoding saving to the metadata saving", () => {
        expect(assetCompressionSavedBytes({
            stripped: 4,
            metadataBytes: 1_000,
            compressed: 2,
            beforeBytes: 10_000,
            afterBytes: 6_000,
        })).toBe(5_000);
    });

    it("never reports a negative saving for a pass that kept larger files", () => {
        // Both passes refuse a re-encode that came out bigger, so this should not arise - and a
        // report that showed "-3 KB saved" would be read as a build that made the package worse.
        expect(assetCompressionSavedBytes({
            stripped: 0,
            metadataBytes: 0,
            compressed: 1,
            beforeBytes: 100,
            afterBytes: 400,
        })).toBe(0);
    });
});

describe("assetCompressionDidSomething", () => {
    const nothing = { stripped: 0, metadataBytes: 0, compressed: 0, beforeBytes: 0, afterBytes: 0 };

    it("is false for a run whose passes touched no file", () => {
        expect(assetCompressionDidSomething({ images: nothing, media: nothing })).toBe(false);
    });

    it("is true when a pass only removed metadata", () => {
        expect(assetCompressionDidSomething({
            images: { ...nothing, stripped: 1, metadataBytes: 20 },
            media: nothing,
        })).toBe(true);
    });

    it("is true when only the other pass did anything", () => {
        expect(assetCompressionDidSomething({
            images: nothing,
            media: { ...nothing, compressed: 1, beforeBytes: 90, afterBytes: 40 },
        })).toBe(true);
    });
});
