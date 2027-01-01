import { describe, expect, it } from "vitest";
import type { BuildPreflightCode } from "@shared/types/gameBuild";
import type { CommandLineBuildOutcome } from "@shared/types/commandLineBuild";
import type { GameBuildFormat, GameBuildPlatform } from "@shared/types/gameBuild";
import type { SigningPlatform } from "@shared/types/signing";
import { commandLineSigningReport } from "./commandLineBuildSigning";

function report(options: {
    platform?: GameBuildPlatform;
    format?: GameBuildFormat;
    allowUnsigned?: boolean;
    outcome?: CommandLineBuildOutcome;
    findings?: BuildPreflightCode[];
    supplied?: SigningPlatform[];
} = {}) {
    return commandLineSigningReport({
        plan: {
            platform: options.platform ?? "android",
            format: options.format ?? "apk",
            allowUnsigned: options.allowUnsigned ?? false,
        },
        outcome: options.outcome ?? "success",
        findings: (options.findings ?? []).map(code => ({ code })),
        credentials: (options.supplied ?? []).map(platform => ({ platform })),
    });
}

describe("commandLineSigningReport", () => {
    it("does not call an Android project export signable or signed, even with a supplied Android credential", () => {
        expect(report({ format: "android-project", supplied: ["android"] })).toEqual({
            signable: false,
            signed: false,
            unsignedAccepted: false,
        });
    });

    it("reports a successfully signed APK with the credential source it actually used", () => {
        expect(report({ supplied: ["android"] })).toEqual({
            signable: true,
            signed: true,
            unsignedAccepted: false,
            credentialSource: "command-line",
        });
        expect(report()).toEqual({
            signable: true,
            signed: true,
            unsignedAccepted: false,
            credentialSource: "vault",
        });
    });

    it("keeps a credential for a different platform from being reported as this build's source", () => {
        expect(report({ platform: "windows", format: "nsis", supplied: ["android"] })).toEqual({
            signable: true,
            signed: true,
            unsignedAccepted: false,
            credentialSource: "vault",
        });
    });

    it("does not report signed for a failed, refused or unsigned result", () => {
        for (const outcome of ["gate-refused", "build-failed", "invocation"] as const) {
            expect(report({ outcome, supplied: ["android"] })).toEqual({
                signable: true,
                signed: false,
                unsignedAccepted: false,
            });
        }
        for (const finding of ["unsigned", "unsigned-android", "unsigned-ios"] as const) {
            expect(report({ findings: [finding], supplied: ["android"] })).toEqual({
                signable: true,
                signed: false,
                unsignedAccepted: false,
            });
        }
    });

    it("does not treat a Player publisher signature as an OS code signature", () => {
        expect(report({ platform: "player", format: "nlgame", supplied: ["player"] })).toEqual({
            signable: false,
            signed: false,
            unsignedAccepted: false,
        });
    });

    it("retains whether the caller accepted an unsigned build", () => {
        expect(report({ allowUnsigned: true, findings: ["unsigned-android"] })).toEqual({
            signable: true,
            signed: false,
            unsignedAccepted: true,
        });
    });

    it("has no signable platform without a plan", () => {
        expect(commandLineSigningReport({ plan: null, outcome: "invocation", findings: [], credentials: [] })).toEqual({
            signable: false,
            signed: false,
            unsignedAccepted: false,
        });
    });
});

