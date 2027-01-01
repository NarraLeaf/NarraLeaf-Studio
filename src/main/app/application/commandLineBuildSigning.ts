import type { BuildPreflightCode, BuildPreflightFinding } from "@shared/types/gameBuild";
import type { CommandLineBuildOutcome, CommandLineBuildReport } from "@shared/types/commandLineBuild";
import { describeBuildSigning } from "@shared/utils/buildSigning";
import type { CommandLineBuildPlan } from "./commandLineBuildPlan";
import type { CommandLineSigningCredential } from "./commandLineSigning";

/**
 * Findings that say the package will carry no code signature of its own.
 *
 * Warnings, because an unsigned build is a legitimate thing to make. The command
 * line stops on them only because nobody is there to acknowledge the dialog's
 * warning; the report itself records the outcome without turning it into a failure.
 * `unsigned-player` is not listed: a Player package's publisher signature is
 * optional and its own field, not an OS-enforced signature over a binary.
 */
export const UNSIGNED_FINDING_CODES: readonly BuildPreflightCode[] = ["unsigned", "unsigned-android", "unsigned-ios"];

/**
 * The signing block of a command-line build report.
 *
 * `signable` follows the format actually requested, not the platform alone: an
 * Android project export is a folder of source and carries no package signature,
 * even though another Android format does. `credentialSource` is emitted only
 * once the run actually signed something, so a supplied credential that no output
 * consumed is never reported as its source.
 */
export function commandLineSigningReport(input: {
    plan: Pick<CommandLineBuildPlan, "platform" | "format" | "allowUnsigned"> | null;
    outcome: CommandLineBuildOutcome;
    findings: readonly Pick<BuildPreflightFinding, "code">[];
    credentials: readonly Pick<CommandLineSigningCredential, "platform">[];
}): CommandLineBuildReport["signing"] {
    const usage = describeBuildSigning(input.plan
        ? [{ platform: input.plan.platform, formats: [input.plan.format] }]
        : undefined);
    const signable = usage.codeSigningSlots.length > 0;
    const signed = signable
        && input.outcome === "success"
        && !input.findings.some(finding => UNSIGNED_FINDING_CODES.includes(finding.code));
    if (!signed) {
        return {
            signable,
            signed: false,
            unsignedAccepted: input.plan?.allowUnsigned ?? false,
        };
    }
    const supplied = usage.codeSigningSlots.some(slot =>
        input.credentials.some(credential => credential.platform === slot));
    return {
        signable: true,
        signed: true,
        unsignedAccepted: input.plan?.allowUnsigned ?? false,
        credentialSource: supplied ? "command-line" : "vault",
    };
}

