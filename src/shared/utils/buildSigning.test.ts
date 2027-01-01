import { describe, expect, it } from "vitest";
import type { GameBuildFormat, GameBuildTarget } from "@shared/types/gameBuild";
import { describeBuildSigning, signingPlatformForTarget } from "./buildSigning";

function target(...entries: [GameBuildTarget["platform"], ...GameBuildTarget["formats"]][]): GameBuildTarget[] {
    return entries.map(([platform, ...formats]) => ({ platform, formats }));
}

describe("describeBuildSigning", () => {
    it("gives an Android project export no credential slot and no file artifact", () => {
        expect(describeBuildSigning(target(["android", "android-project"]))).toEqual({
            slots: [],
            hasFileArtifacts: false,
            codeSigningSlots: [],
        });
    });

    it("requires Android signing and GPG for APK/AAB packages, with or without the project", () => {
        for (const formats of [["apk"], ["aab"], ["android-project", "apk"]] as GameBuildFormat[][]) {
            expect(describeBuildSigning(target(["android", ...formats]))).toEqual({
                slots: ["linux", "android"],
                hasFileArtifacts: true,
                codeSigningSlots: ["android"],
            });
        }
    });

    it("treats directory-only exports as producing no file for checksums or GPG", () => {
        for (const selection of [
            target(["web", "dir"]),
            target(["linux", "dir"]),
            target(["windows", "dir"]),
            target(["macos", "dir"]),
        ]) {
            const description = describeBuildSigning(selection);
            expect(description.hasFileArtifacts).toBe(false);
            expect(description.slots).not.toContain("linux");
        }
    });

    it("keeps a desktop platform's code-signing slot even when it only lays out a folder", () => {
        expect(describeBuildSigning(target(["windows", "dir"]))).toEqual({
            slots: ["windows"],
            hasFileArtifacts: false,
            codeSigningSlots: ["windows"],
        });
    });

    it("adds the global GPG slot to file-producing web and desktop exports", () => {
        expect(describeBuildSigning(target(["web", "zip"]))).toEqual({
            slots: ["linux"],
            hasFileArtifacts: true,
            codeSigningSlots: [],
        });
        expect(describeBuildSigning(target(["windows", "zip"]))).toEqual({
            slots: ["windows", "linux"],
            hasFileArtifacts: true,
            codeSigningSlots: ["windows"],
        });
    });

    it("keeps the Player publisher slot but does not call it an OS code signature", () => {
        expect(describeBuildSigning(target(["player", "nlgame"]))).toEqual({
            slots: ["linux", "player"],
            hasFileArtifacts: true,
            codeSigningSlots: [],
        });
    });

    it("unions mixed selections and deduplicates repeated platforms", () => {
        expect(describeBuildSigning(target(
            ["android", "android-project"],
            ["web", "zip"],
            ["macos", "dir", "dmg"],
            ["macos", "zip"],
        ))).toEqual({
            slots: ["macos", "linux"],
            hasFileArtifacts: true,
            codeSigningSlots: ["macos"],
        });
    });

    it("ignores formats the platform does not offer and empty selections", () => {
        expect(describeBuildSigning(undefined)).toEqual({
            slots: [],
            hasFileArtifacts: false,
            codeSigningSlots: [],
        });
        expect(describeBuildSigning(target(["android", "zip"]))).toEqual({
            slots: [],
            hasFileArtifacts: false,
            codeSigningSlots: [],
        });
    });
});

describe("signingPlatformForTarget", () => {
    it("maps each build target onto the slot it signs from", () => {
        expect(signingPlatformForTarget("windows")).toBe("windows");
        expect(signingPlatformForTarget("macos")).toBe("macos");
        expect(signingPlatformForTarget("linux")).toBe("linux");
        expect(signingPlatformForTarget("android")).toBe("android");
        expect(signingPlatformForTarget("ios")).toBe("ios");
        expect(signingPlatformForTarget("player")).toBe("player");
    });

    it("gives the web export no slot", () => {
        // Not "forgotten": a web export is files on a server, with nothing to
        // sign and nothing that would check a signature.
        expect(signingPlatformForTarget("web")).toBeNull();
    });
});
