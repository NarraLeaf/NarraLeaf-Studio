import path from "path";
import {
    androidProjectExportDirName,
    gameBuildArtifactBaseName,
    type BuildPreflightFinding,
} from "@shared/types/gameBuild";
import { isBuiltinAppTagId, type ProjectAppTag } from "@shared/types/appTag";
import type { ProjectConfigData } from "@shared/utils/nlproj";
import { readProjectVersion } from "./preflight";
import { checkAndroidProjectDestination } from "../../../../buildWorker/androidProject/generateAndroidProject";

export const DEFAULT_GAME_BUILD_OUTPUT_DIR_NAME = "dist";

/** The one definition of where a build writes, shared by preflight and execution. */
export function resolveBuildOutputDirectory(
    projectPath: string,
    requestedOutputDir: string | undefined,
): string {
    return requestedOutputDir?.trim()
        ? path.resolve(requestedOutputDir.trim())
        : path.join(path.resolve(projectPath), DEFAULT_GAME_BUILD_OUTPUT_DIR_NAME);
}

/** The project and variant name behind every artifact filename, never the display-name override. */
export function resolveArtifactBaseName(
    projectConfig: ProjectConfigData | null,
    projectPath: string,
    variant: ProjectAppTag,
): string {
    const projectName = projectConfig?.name?.trim()
        || path.basename(projectPath)
        || "NarraLeaf Game";
    return gameBuildArtifactBaseName(
        projectName,
        isBuiltinAppTagId(variant.id) ? null : variant.name,
    );
}

/** The variant or project version before the 0.0.0 fallback used for artifact names. */
export function resolveDeclaredVersion(
    projectConfig: ProjectConfigData | null,
    variant: ProjectAppTag,
): string | undefined {
    return variant.overrides.version ?? readProjectVersion(projectConfig);
}

export type AndroidProjectOutputLayout = {
    outputDir: string;
    outputName: string;
    destination: string;
};

export function resolveAndroidProjectOutputLayout(input: {
    projectConfig: ProjectConfigData | null;
    projectPath: string;
    requestedOutputDir: string | undefined;
    variant: ProjectAppTag;
}): AndroidProjectOutputLayout {
    const outputDir = resolveBuildOutputDirectory(input.projectPath, input.requestedOutputDir);
    const outputName = androidProjectExportDirName(
        resolveArtifactBaseName(input.projectConfig, input.projectPath, input.variant),
        resolveDeclaredVersion(input.projectConfig, input.variant) ?? "0.0.0",
    );
    return { outputDir, outputName, destination: path.join(outputDir, outputName) };
}

/** A pre-existing export folder is blocking; it is never removed or overwritten. */
export async function collectAndroidProjectOutputFindings(
    layout: AndroidProjectOutputLayout,
): Promise<BuildPreflightFinding[]> {
    try {
        const check = await checkAndroidProjectDestination(layout.outputDir, layout.outputName);
        if (check.occupied) {
            return [{
                code: "android-project-output-exists",
                severity: "error",
                section: "output",
                detail: { outputDir: check.destination },
            }];
        }
        return [];
    } catch {
        return [{
            code: "output-not-writable",
            severity: "error",
            section: "output",
            detail: { outputDir: layout.destination },
        }];
    }
}
