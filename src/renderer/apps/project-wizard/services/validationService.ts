import { transliterate } from "transliteration";
import { translate } from "@/lib/i18n";
import { getInterface } from "@/lib/app/bridge";
import { FsRejectErrorCode, FsRequestResult } from "@shared/types/os";
import { parseVcsRemoteUrl } from "@shared/types/vcs";
import { getLocaleMeta, type LocaleCode } from "@shared/i18n";
import { authorNameForAppId, isValidNewAppId, prefixAppIdWithAuthor, uniqueAppId } from "@shared/project/appIdSuggestion";
import { ProjectData, DirectoryValidationResult, ProjectFlow, ValidationErrors } from "../types";

/** Han characters, which read differently in Chinese and in Japanese. */
const HAN = /\p{Script=Han}/u;
/** Hiragana and katakana: a name holding them is Japanese. */
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;

/**
 * Service for handling all validation logic in the project wizard
 */
export class ValidationService {
    /**
     * The identifier suggested for a project name, or "" when the name cannot be spelled in ASCII
     * without guessing how it is read.
     *
     * `transliterate` reads every Han character as Mandarin: right for a Chinese title, wrong for a
     * Japanese one (放課後 is "houkago", not "fang-ke-hou"), and a name alone does not say which it
     * is. So Han characters are read only for someone working in Chinese, and never beside kana,
     * which only Japanese writes. Otherwise the field is left for the author, who knows how the
     * title is read; it is required, so the wizard does not continue without one. Kana, Hangul and
     * accented Latin romanize without ambiguity and are always suggested.
     */
    static generateAppId(name: string, locale: LocaleCode): string {
        if (HAN.test(name) && (KANA.test(name) || !getLocaleMeta(locale).intl.toLowerCase().startsWith("zh"))) {
            return "";
        }
        const transliterated = transliterate(name);

        return transliterated
            .toLowerCase()
            .replace(/[^a-z0-9\s-]/g, '') // Remove special characters except spaces and hyphens
            .replace(/\s+/g, '-') // Replace spaces with hyphens
            .replace(/-+/g, '-') // Replace multiple hyphens with single hyphen
            .replace(/^-|-$/g, '') // Remove leading/trailing hyphens
            .substring(0, 50); // Limit length
    }

    /**
     * The app ID the field offers: the name's, with the author's in front, and none another project
     * on this machine uses (see `@shared/project/appIdSuggestion` for why each).
     *
     * The author is read by the same rule as the name, so a Chinese author line is spelled in pinyin
     * only for somebody working in Chinese. `isTaken` is asked of every candidate.
     */
    static suggestAppId(input: {
        name: string;
        author: string;
        locale: LocaleCode;
        isTaken: (appId: string) => boolean;
    }): string {
        const game = this.generateAppId(input.name, input.locale);
        const author = this.generateAppId(authorNameForAppId(input.author), input.locale);
        return uniqueAppId(prefixAppIdWithAuthor(game, author), input.isTaken);
    }

    /**
     * Whether an app id can be written down as typed.
     *
     * Two shapes, both lowercase. A bare name (`my-game`), which a build files under NarraLeaf's own
     * namespace; and a reverse-domain id (`com.studio.game`), which a build uses as the package and
     * bundle id verbatim - `deriveGameAppId` was written to take one, and a studio publishing to a
     * store needs its own. The dotted shape is held to that function's own pattern, so every id the
     * wizard accepts with a dot is one the build takes as it is, and none of its segments is empty or
     * ends in a hyphen. That also keeps a dot from ending the name of the project's folder, which is
     * named after this id and which Windows would silently shorten.
     */
    static validateAppId(appId: string): boolean {
        // Shared with the agent endpoint's `project_create`, which makes projects too.
        return isValidNewAppId(appId);
    }

    /**
     * Validate location path
     */
    static validateLocation(location: string): string | undefined {
        if (!location || location.trim() === "") {
            return translate("wizard.validation.locationRequired");
        }
        return undefined;
    }

    /**
     * Keep drive/root probing out of the renderer because filesystem access is permission-scoped.
     * The target directory checks below surface invalid or unauthorized paths.
     */
    static async validatePathDrive(_path: string, _platformInfo?: any): Promise<{ success: boolean; error?: string }> {
        return { success: true };
    }

    /**
     * Validate directory and return detailed information
     */
    static async validateDirectory(path: string): Promise<{ success: boolean; error?: string; data?: DirectoryValidationResult }> {
        try {
            const interface_ = getInterface();

            // Check if directory exists
            const dirExistsResult = await interface_.fs.isDirExists(path);
            if (!dirExistsResult.success) {
                return { success: false, error: translate("wizard.validation.checkExistenceFailed") };
            }
            const dirExists = this.unwrapFsResult(dirExistsResult.data, translate("wizard.validation.checkExistenceFailed"));
            if (!dirExists.success) {
                return { success: false, error: dirExists.error };
            }

            if (!dirExists.data) {
                return {
                    success: true,
                    data: {
                        exists: false,
                        isDirectory: false,
                        isEmpty: true,
                        canWrite: true
                    }
                };
            }

            // Check if it's actually a directory
            const isDirResult = await interface_.fs.isDir(path);
            if (!isDirResult.success) {
                return { success: false, error: translate("wizard.validation.checkIsDirFailed") };
            }
            const isDir = this.unwrapFsResult(isDirResult.data, translate("wizard.validation.checkIsDirFailed"));
            if (!isDir.success) {
                return { success: false, error: isDir.error };
            }

            if (!isDir.data) {
                return {
                    success: true,
                    data: {
                        exists: true,
                        isDirectory: false,
                        isEmpty: true,
                        canWrite: false
                    }
                };
            }

            // Check if directory is empty (check both files and subdirectories)
            // Use fs.list which now returns all entries (files and directories) via Fs.dirEntries
            const listResult = await interface_.fs.list(path);
            if (!listResult.success) {
                return { success: false, error: translate("wizard.validation.listContentsFailed") };
            }
            const entries = this.unwrapFsResult(listResult.data, translate("wizard.validation.listContentsFailed"));
            if (!entries.success) {
                return { success: false, error: entries.error };
            }

            // Directory is empty if the list has no entries
            const isEmpty = (entries.data?.length ?? 0) === 0;

            // For now, assume we can write if it exists and is a directory
            // In a real implementation, you might want to check write permissions
            const canWrite = true;

            return {
                success: true,
                data: {
                    exists: true,
                    isDirectory: true,
                    isEmpty,
                    canWrite
                }
            };
        } catch (error) {
            return { success: false, error: translate("wizard.validation.failedToValidate") };
        }
    }

    private static unwrapFsResult<T>(result: FsRequestResult<T> | undefined, fallback: string): { success: true; data: T } | { success: false; error: string } {
        if (!result) {
            return { success: false, error: fallback };
        }
        if (!result.ok) {
            // A folder typed into the box rather than picked has no access grant yet, and main's
            // refusal is an English sentence with the path in it. The author's next move is the
            // folder button beside the box, so that is what the message says.
            if (result.error.code === FsRejectErrorCode.PERMISSION_DENIED) {
                return { success: false, error: translate("wizard.validation.pickToGrantAccess") };
            }
            return { success: false, error: result.error.message || fallback };
        }
        return { success: true, data: result.data };
    }

    /**
     * Comprehensive project directory validation
     */
    static async validateProjectDirectory(path: string, platformInfo?: any): Promise<{
        success: boolean;
        errors: ValidationErrors;
        data?: DirectoryValidationResult;
    }> {
        const errors: ValidationErrors = {};

        const locationError = this.validateLocation(path);
        if (locationError) {
            errors.location = locationError;
            return { success: false, errors };
        }

        try {
            // First validate that the path points to a valid drive/location
            const driveValidation = await this.validatePathDrive(path, platformInfo);
            if (!driveValidation.success) {
                errors.directory = driveValidation.error || translate("wizard.validation.invalidPath");
                return { success: false, errors };
            }

            const validationResult = await this.validateDirectory(path);

            if (validationResult.success && validationResult.data) {
                // Check if directory is valid for project creation
                // Note: Directory not existing is OK since we will create it
                // Only show errors for actual problems (file exists, no write permission, not empty)
                if (validationResult.data.exists && !validationResult.data.isDirectory) {
                    errors.directory = translate("wizard.validation.notADirectory");
                } else if (validationResult.data.exists && !validationResult.data.canWrite) {
                    errors.directory = translate("wizard.validation.cannotWrite");
                } else if (validationResult.data.exists && !validationResult.data.isEmpty) {
                    errors.directory = translate("wizard.validation.notEmpty");
                }
                // If all checks pass or directory doesn't exist (which is OK), clear directory error
                else {
                    errors.directory = undefined;
                }

                return {
                    success: !errors.location && !errors.directory,
                    errors,
                    data: validationResult.data
                };
            } else {
                errors.directory = validationResult.error || translate("wizard.validation.validationFailed");
                return { success: false, errors };
            }
        } catch (error) {
            errors.directory = translate("wizard.validation.failedToValidate");
            return { success: false, errors };
        }
    }

    /**
     * Check if all validation passes for current step
     */
    static isStepValid(step: string, projectData: ProjectData, flow: ProjectFlow): boolean {
        switch (step) {
            // Only the create flow has anything to pick here. The other two origins are complete
            // the moment they are selected, and gating them on a template would be gating them on
            // a list they are not looking at.
            case "origin":
                return flow !== "create" || projectData.template !== "";
            case "project":
                // No check on `versionControl`: it is a closed union with a default, so unlike the
                // free-form string it used to be there is no "not chosen yet" state to guard.
                return projectData.name.trim() !== "" &&
                       projectData.appId.trim() !== "" &&
                       this.validateAppId(projectData.appId) &&
                       projectData.location.trim() !== "";
            // Empty means the author typed a size outside the bounds; the stage page clears it
            // rather than keeping the last good one, so this is what stops them walking on.
            case "stage":
                return projectData.resolution !== "";
            // Both answers are picked on the page now, so both gate the button that unpacks.
            case "import":
                return projectData.packagePath.trim() !== "" &&
                       projectData.location.trim() !== "";
            case "source":
            // The clone page asks for nothing of its own - it acts on what Source collected - so
            // it is valid under exactly the same conditions. Falls through rather than repeating
            // them, because two copies would be one copy away from a button that can be pressed
            // on a page whose inputs are incomplete.
            case "clone":
                return parseVcsRemoteUrl(projectData.remoteUrl) !== null &&
                       projectData.location.trim() !== "";
            // Everything the earlier pages gated, re-asserted: this is the page with the button
            // that writes, and it is reachable by walking back and forth.
            case "review":
                return this.isStepValid("project", projectData, flow) &&
                       this.isStepValid("stage", projectData, flow);
            default:
                return false;
        }
    }
}
