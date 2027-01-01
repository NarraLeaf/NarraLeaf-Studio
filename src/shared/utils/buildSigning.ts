import {
    GAME_BUILD_FORMATS_BY_PLATFORM,
    type GameBuildFormat,
    type GameBuildPlatform,
    type GameBuildTarget,
} from "@shared/types/gameBuild";
import type { SigningPlatform } from "@shared/types/signing";

/**
 * What a build selection actually asks of signing, shared by preflight, the
 * build itself, the command-line report and the dialog.
 *
 * The target alone cannot answer this: Android's editable project shares its
 * platform with APK/AAB but is not a package, and Linux's GPG slot is a global
 * detached signature over regular-file artifacts rather than a property of a
 * Linux target. Both rules used to be repeated at each call site and drifted.
 */

/**
 * Whether a format's top-level artifact is a regular file (the unit checksums
 * and GPG sign) or a directory. Total on purpose: a new format has to answer
 * this instead of silently falling outside the set.
 */
const FORMAT_ARTIFACT_KIND: Record<GameBuildFormat, "file" | "directory"> = {
    dir: "directory",
    "android-project": "directory",
    zip: "file",
    nsis: "file",
    dmg: "file",
    appimage: "file",
    nlgame: "file",
    apk: "file",
    aab: "file",
    ipa: "file",
};

/** Slots that can carry an OS-enforced package signature. */
const CODE_SIGNING_SLOTS: ReadonlySet<SigningPlatform> = new Set([
    "windows",
    "macos",
    "android",
    "ios",
]);

const SLOT_ORDER: readonly SigningPlatform[] = [
    "windows",
    "macos",
    "linux",
    "android",
    "ios",
    "player",
];

/**
 * The signing slot each platform draws on. Total on purpose: a new platform
 * must answer this question instead of quietly settling as "unsigned".
 *
 * `requiresFileArtifact` narrows a slot to selections that write a regular
 * file: Android's editable project is not an install package and never reads
 * the Android credential, and Linux's GPG is a detached signature over files,
 * so a folder-only Linux export has nothing for it to cover. Desktop folders
 * keep their slot because they can hold already-signed binaries.
 */
const PLATFORM_SIGNING_RULES: Record<
    GameBuildPlatform,
    { slot: SigningPlatform | null; requiresFileArtifact?: boolean }
> = {
    windows: { slot: "windows" },
    macos: { slot: "macos" },
    linux: { slot: "linux", requiresFileArtifact: true },
    web: { slot: null },
    player: { slot: "player" },
    android: { slot: "android", requiresFileArtifact: true },
    ios: { slot: "ios" },
};

/**
 * The signing slot a build target draws its credential from, or null when the
 * target has none to draw. A web export is files on a server, with nothing to
 * sign and nothing to check a signature. A Player game package carries a
 * publisher signature the Player checks and pins.
 */
export function signingPlatformForTarget(platform: GameBuildPlatform): SigningPlatform | null {
    return PLATFORM_SIGNING_RULES[platform].slot;
}

export type BuildSigningDescription = {
    /** Credential slots that can affect this selection, including the global GPG slot. */
    slots: SigningPlatform[];
    /** Whether at least one top-level artifact is a regular file. */
    hasFileArtifacts: boolean;
    /** Slots whose artifacts can carry an OS-enforced package signature. */
    codeSigningSlots: SigningPlatform[];
};

/**
 * Resolve the signing slots and file-output shape of a target selection.
 *
 * Only formats the platform actually offers are considered. `dir` and
 * `android-project` emit directories, and `writeArtifactDigests` deliberately
 * skips directories, so neither creates anything for checksums or GPG to sign.
 * Any selection with a regular-file artifact can use the detached GPG slot,
 * even when no Linux target is selected.
 */
export function describeBuildSigning(
    targets: readonly GameBuildTarget[] | undefined,
): BuildSigningDescription {
    const selected = new Set<SigningPlatform>();
    let hasFileArtifacts = false;

    for (const target of targets ?? []) {
        const offered = GAME_BUILD_FORMATS_BY_PLATFORM[target.platform] ?? [];
        const formats = target.formats.filter(format => offered.includes(format));
        if (formats.length === 0) {
            continue;
        }
        const writesFile = formats.some(format => FORMAT_ARTIFACT_KIND[format] === "file");
        if (writesFile) {
            hasFileArtifacts = true;
        }

        const rule = PLATFORM_SIGNING_RULES[target.platform];
        if (!rule || rule.slot === null) {
            continue;
        }
        if (rule.requiresFileArtifact && !writesFile) {
            continue;
        }
        selected.add(rule.slot);
    }

    // GPG signs the regular-file artifacts of every platform, not Linux's alone.
    if (hasFileArtifacts) {
        selected.add("linux");
    }

    const slots = SLOT_ORDER.filter(slot => selected.has(slot));
    return {
        slots,
        hasFileArtifacts,
        codeSigningSlots: slots.filter(slot => CODE_SIGNING_SLOTS.has(slot)),
    };
}
