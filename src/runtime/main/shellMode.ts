import { isShippedSealedBuild } from "@shared/utils/runtimeStartupArguments";

/**
 * The mode a game runs in before its pack is open.
 *
 * Where the player's files are, whether a second copy may start, what the command line may carry
 * and whether the console speaks are all settled before app-ready, which is before anything can
 * open the pack. They are settled from the two things that can be read synchronously: the word in
 * the loose app manifest, and the form the build is in.
 *
 * The manifest's word stands for every build an author runs - a preview, a test run, a compiled app
 * directory, a package whose content is loose. The shipped form of a sealed build is production
 * whatever its manifest says or leaves out: Studio only ever packages a sealed build as one, so
 * there the form is the better witness. It is the form `honoursDebuggableMarker` refuses its marker
 * to, asked through the same predicate.
 *
 * The pack's own `mode` stays authoritative for everything decided once the pack is open.
 *
 * Comments in English per project convention.
 */

export type ShellMode = "preview" | "production";

export interface ShellModeFacts {
    /** `narraleaf.mode` as the loose app manifest has it; a manifest that does not say reads as preview. */
    manifestMode: ShellMode;
    /** Whether the content is sealed: the protected store sits beside the runtime. */
    sealed: boolean;
    /** Whether this is a packaged application rather than an app directory someone ran by hand. */
    packaged: boolean;
}

/** The mode this launch acts in until its pack is open. */
export function resolveShellMode(build: ShellModeFacts): ShellMode {
    return isShippedSealedBuild(build) ? "production" : build.manifestMode;
}
