import { getInterface } from "@/lib/app/bridge";
import { translate } from "@/lib/i18n";

/**
 * Service for handling directory operations in the project wizard
 */
export class DirectoryService {
    /**
     * Get default project directory for the user's platform
     */
    static async getDefaultProjectDirectory(): Promise<{ success: boolean; data?: { dir: string }; error?: string }> {
        try {
            const interface_ = getInterface();
            const result = await interface_.workspace.getDefaultProjectDirectory();

            if (result && result.success && result.data.dir) {
                return { success: true, data: { dir: result.data.dir } };
            } else {
                // No guess in its place: a literal "~/Projects" is not a path the disk resolves, and
                // the location box would offer it as if it were. Empty leaves the author to browse.
                console.warn("Failed to get platform-specific directory");
                return { success: false, error: "no default project directory" };
            }
        } catch (error) {
            console.error("Failed to get default project directory:", error);
            return { success: false, error: String(error) };
        }
    }

    /**
     * Select project directory using system dialog
     */
    static async selectProjectDirectory(): Promise<{ success: boolean; data?: { dest: string | null }; error?: string }> {
        try {
            const interface_ = getInterface();
            const result = await interface_.selectProjectDirectory();
            return result;
        } catch (error) {
            console.error("Failed to select directory:", error);
            return { success: false, error: translate("wizard.validation.selectDirectoryFailed") };
        }
    }
}
