import { getInterface } from "@/lib/app/bridge";
import { translate } from "@/lib/i18n";
import { isValidLocaleCode, localeAutonym } from "@shared/types/localization";
import { parseStageSize, stageOrientation } from "@shared/types/stageSize";
import {
    DEFAULT_MOBILE_CONFIGURATION,
    DEFAULT_NETWORK_CONFIGURATION,
    NEW_PROJECT_TEXT_REVEAL_DURATION,
    normalizePlayerPreferences,
} from "@/lib/workspace/project/configuration";
import type { ProjectAppConfiguration } from "@/lib/workspace/project/configuration";
import { ProjectData } from "../types";
import { encodeProjectConfig, getProjectConfigFileName, type ProjectConfigData } from "@shared/utils/nlproj";
import {
    PROJECT_DEPENDENCY_SCHEMA_VERSION,
    type ProjectPluginDependency,
} from "@shared/types/pluginDependencies";

import { BaseFileSystemService } from "@/lib/workspace/services/core/FileSystem";
import { BaseProjectService } from "@/lib/workspace/services/core/ProjectService";
import { join } from "@shared/utils/path";
import { VCS_PROJECT_CREATED_MESSAGE } from "@shared/vcs/systemRevisionMessage";
import { WindowAppType } from "@shared/types/window";
import { throwException } from "@shared/utils/error";
import { DEFAULT_UI_SURFACE_SIZE } from "@shared/constants/ui-editor";
import type { UISurfaceDesignSize } from "@shared/types/ui-editor/document";
import { NEW_PROJECT_DIRECTORIES, newProjectFiles } from "@shared/project/newProject";

/**
 * Service for handling project creation logic
 */
export class ProjectService {
    /**
     * `versionControlError` with `open`: the project is on disk but its repository could not be
     * made. The window is then left open, so the author learns it here - where they chose version
     * control - rather than from a status bar later, and `open` finishes the hand-off.
     */
    static async createProject(
        projectData: ProjectData,
    ): Promise<{ success: boolean; error?: string; versionControlError?: string; open?: () => void }> {
        const basePath = projectData.location;
        // Set once this call has written into the folder: from then on a failure has something to
        // take back. The folder was checked to be new or empty, so everything in it is ours.
        let wroteInto: "created" | "existing" | null = null;
        try {
            console.log("Creating project:", projectData);

            // Ensure project directory exists before writing files
            const dirExists = throwException(await BaseFileSystemService.isDirExists(basePath));
            if (!dirExists) {
                throwException(await BaseFileSystemService.createDir(basePath));
            }
            wroteInto = dirExists ? "existing" : "created";

            // The stage the project is authored in. Read once and used for BOTH the manifest and
            // the interface document, because they are the same fact told to two readers: the
            // story preview and every surface created later read `metadata.resolution`, while the
            // editor lays out against the surface's own `designSize`. They disagreed whenever a
            // content template was applied - the template's surfaces landed at the size they were
            // drawn for while the manifest kept whatever the author had picked - and nothing on
            // screen said so. The wizard now only offers sizes the chosen template declares, so
            // this one value is true of both.
            const designSize = getDesignSize(projectData.resolution);

            // Write .nlproj (msgpack-encoded project config)
            const projectConfigFileName = getProjectConfigFileName(projectData.name);
            const projectConfigPath = join(basePath, projectConfigFileName);
            const projectConfig = BaseProjectService.getInitialConfig({
                name: projectData.name,
                identifier: projectData.appId,
                metadata: {
                    description: projectData.description,
                    author: projectData.author,
                    website: projectData.website,
                    // Written even though the project panel can edit it, because leaving it unset
                    // is not neutral: the build preflight refuses outright on a missing version
                    // (`version-missing`), so every project created without one had to be sent
                    // back to the panel before it could be packaged even once.
                    version: projectData.version,
                    resolution: designSize,
                },
                app: buildAppConfiguration(projectData, designSize),
            });
            const encoded = encodeProjectConfig(projectConfig);
            throwException(await BaseFileSystemService.writeRaw(projectConfigPath, encoded));

            // The empty project both project writers start from - see `@shared/project/newProject`,
            // which the agent endpoint's `project_create` writes from as well.
            for (const directory of NEW_PROJECT_DIRECTORIES) {
                throwException(await BaseFileSystemService.createDir(join(basePath, ...directory)));
            }
            for (const file of newProjectFiles(designSize, createId, projectData.sourceLocale.trim())) {
                throwException(await BaseFileSystemService.write(join(basePath, ...file.path), file.text, "utf-8"));
            }

            // A template's content goes on top of the skeleton, replacing the empty
            // defaults just written (the one-blank-page interface document, the empty
            // asset shards) with the authored versions. Before version control, so the
            // first revision is the project the author received rather than an empty
            // one that grew its content in a second commit.
            if (projectData.contentTemplateId) {
                const scaffolded = await this.applyProjectTemplate(
                    basePath,
                    projectData.contentTemplateId,
                    projectData.sourceLocale.trim(),
                    projectData.leaveOutParts,
                );
                const withLocales = await this.registerTemplateLocales(
                    projectConfigPath,
                    projectConfig,
                    scaffolded.locales,
                );
                await this.registerTemplateDependencies(
                    projectConfigPath,
                    withLocales,
                    scaffolded.dependencies,
                );
            }

            // LAST, and only after every file above is on disk: the first revision is a snapshot of
            // the working tree, so a repository created earlier would record a project that is
            // half-written. Nothing is committed twice - `initRepository` stages the whole root.
            let versionControlError: string | null = null;
            if (projectData.versionControl === "lore") {
                versionControlError = await this.enableVersionControl(basePath);
            }

            // Studio wrote this project, so it opens as Studio's own rather than waiting for the
            // author to vouch for it under Settings. Before the hand-off, because the launcher
            // opens the path the moment this window closes. A refusal is not a failed creation -
            // the files are on disk - so it is logged and the project opens as one to be trusted.
            const registered = await getInterface().registerCreatedProject(basePath);
            if (!registered.success) {
                console.warn("[Wizard] Project created, but not registered as Studio's own:", registered.error);
            }

            // Both go back with the path because the caller may still have work to do on this
            // project once the window is gone - sending it to a server is the case that put
            // them there - and by then they are inside a MessagePack file. The app id is not
            // decoration: it is the half a repository address can carry.
            const open = () => getInterface().window.closeWith<WindowAppType.ProjectWizard>({
                created: true,
                projectPath: basePath,
                projectName: projectData.name,
                appId: projectData.appId,
            });
            if (versionControlError !== null) {
                return { success: true, versionControlError, open };
            }
            open();

            return { success: true };
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            console.error("Failed to create project:", errorMessage);
            // A half-written project used to stay behind, and pressing Create again was refused for
            // the folder no longer being empty. Taken back, the same press works.
            if (wroteInto !== null) {
                await this.removeHalfWrittenProject(basePath, wroteInto);
            }
            return { success: false, error: errorMessage };
        }
    }

    private static async removeHalfWrittenProject(basePath: string, wroteInto: "created" | "existing"): Promise<void> {
        try {
            if (wroteInto === "created") {
                await BaseFileSystemService.deleteDir(basePath);
                return;
            }
            const entries = await BaseFileSystemService.list(basePath);
            if (!entries.ok) return;
            for (const entry of entries.data) {
                const path = join(basePath, entry.fileName);
                await (entry.type === "directory" ? BaseFileSystemService.deleteDir(path) : BaseFileSystemService.deleteFile(path));
            }
        } catch (cleanupError) {
            console.warn("[Wizard] Could not remove the half-written project:", cleanupError);
        }
    }

    /**
     * Copy the chosen bundled template's content over the project just written.
     *
     * **A failure here does fail the project**, unlike version control below. The
     * difference is what the author is left holding: a project that could not be
     * versioned is still the project they asked for, and the version rail offers
     * Enable in one click. A project whose template did not land is an empty
     * project wearing the name of a template — nothing on screen would say so, and
     * the recovery is to delete the directory and start again. Better to say it now,
     * while the wizard is still open and the message can name what went wrong.
     *
     * The script language goes with it. A template that writes its content in that language hands
     * over that copy — so an author writing in Chinese opens a skeleton whose story, screens and
     * layer names are Chinese, rather than an English one with a Chinese translation attached. The
     * question was already asked on the Stage step and already defaults to the language Studio is
     * being read in; this is what makes the answer mean something.
     */
    private static async applyProjectTemplate(
        projectPath: string,
        templateId: string,
        locale: string,
        leaveOut: readonly string[],
    ): Promise<{ locales: string[]; dependencies: string[] }> {
        const result = await getInterface().projectTemplates.scaffold(templateId, projectPath, locale, [...leaveOut]);
        if (!result.success) {
            throw new Error(result.error || translate("wizard.validation.templateFailed"));
        }
        return {
            locales: result.data?.locales ?? [],
            dependencies: result.data?.dependencies ?? [],
        };
    }

    /**
     * Record the plugins the template's content is built on into the project it just wrote.
     *
     * The dependency table is otherwise derived by scanning the documents, and nothing scans them
     * until the author first runs, exports or rescans the project - while two of the bundled
     * plugins ship switched off. So a project made from a template that uses one would open
     * declaring nothing, and its screens would be a page of unknown nodes with nothing on screen
     * saying why. Declared here, the plugin panel raises the warning on the first open and offers
     * the one press that turns it on.
     *
     * A second write of a file written moments ago, like the languages above and for the same
     * reason: the config has to exist before the template lands, and this is only knowable after.
     *
     * A failure does not fail the project. Everything the author asked for is on disk; what they
     * lose is the prompt, and the first scan writes the table anyway - it recognises a plugin's
     * types by their names, switched on or not. Refusing to finish here would cost them the
     * project over a hint.
     */
    private static async registerTemplateDependencies(
        configPath: string,
        config: ProjectConfigData,
        pluginIds: readonly string[],
    ): Promise<void> {
        if (pluginIds.length === 0) {
            return;
        }
        try {
            const listed = await getInterface().plugins.list();
            if (!listed.success || !listed.data) {
                throw new Error(listed.success ? "Plugin list response was empty" : (listed.error ?? "unknown"));
            }
            const installed = new Map(listed.data.plugins.map(plugin => [plugin.pluginId, plugin] as const));
            const plugins: ProjectPluginDependency[] = [];
            for (const id of [...pluginIds].sort()) {
                const match = installed.get(id);
                if (!match) {
                    // Nothing to record a version against, and an entry without one is dropped by
                    // the table's own reader. The scan will pick it up if the plugin ever arrives.
                    continue;
                }
                plugins.push({
                    id,
                    name: match.manifest.name,
                    publisher: match.manifest.publisher,
                    builtIn: match.builtIn,
                    authoredVersion: match.manifest.version,
                    // The template's screens are built on types this plugin owns, so the documents
                    // do not work without it.
                    hard: true,
                    // Left for the scan: which types are used is a fact about the documents, and
                    // the scan reads them. What it cannot do is run before the first open.
                    usedBy: {},
                });
            }
            if (plugins.length === 0) {
                return;
            }
            throwException(await BaseFileSystemService.writeRaw(configPath, encodeProjectConfig({
                ...config,
                dependencies: { schemaVersion: PROJECT_DEPENDENCY_SCHEMA_VERSION, plugins },
            })));
        } catch (error) {
            console.warn("[Wizard] Project created, but its plugin dependencies were not recorded:", error);
        }
    }

    /**
     * Register the languages the scaffolded project ended up with translations for.
     *
     * A template's `content/` is copied verbatim, but the list of a project's languages is not in
     * there - it lives in the `.nlproj`, which is generated per project and which a template is
     * never allowed to carry. So a template that ships `editor/localization/zh-CN.json` used to
     * hand the author a complete translation and no way to reach it: the localization panel showed
     * the source language alone, and the game had no second language to play in. The files were on
     * disk the whole time. Which files those are depends on the language the content itself is
     * written in — a template's Chinese copy ships an English translation, not a Chinese one — so
     * the codes are read off the project after the copy rather than assumed from the template.
     *
     * This is a second write of a file written moments ago rather than a reordering of the
     * creation, because the config has to exist before the template lands (it is what makes the
     * directory a project) and the languages are only knowable after. Nothing reads the file in
     * between.
     *
     * Only when the project already has a source language: locales without one is a half-configured
     * state that no panel would know how to show, and the wizard always sets one when the author
     * picked a script language.
     */
    private static async registerTemplateLocales(
        configPath: string,
        config: ProjectConfigData,
        codes: string[],
    ): Promise<ProjectConfigData> {
        const app = config.app as ProjectAppConfiguration | undefined;
        const existing = app?.localization;
        if (!existing || !isValidLocaleCode(existing.sourceLocale)) {
            return config;
        }
        const known = new Set(existing.locales.map(entry => entry.code));
        const added = codes.filter(code => isValidLocaleCode(code) && !known.has(code));
        if (!added.length) {
            return config;
        }
        const next: ProjectConfigData = {
            ...config,
            app: {
                ...app,
                localization: {
                    sourceLocale: existing.sourceLocale,
                    locales: [
                        ...existing.locales,
                        ...added.map(code => ({ code, displayName: localeAutonym(code) })),
                    ],
                },
            },
        };
        throwException(await BaseFileSystemService.writeRaw(configPath, encodeProjectConfig(next)));
        return next;
    }

    /**
     * Put the freshly written project under version control, because the author asked for it on
     * the Settings step.
     *
     * **A failure here does not fail the project.** Everything the project IS has already been
     * written and is correct; refusing to finish would leave the author looking at a wizard they
     * cannot re-run - the directory is no longer empty - holding a project that exists on disk and
     * nowhere in Studio. So this logs and returns, and they land in a workspace whose version rail
     * says "Not versioned" over an Enable button. That is the same recovery the rail already
     * offers, reached in one click, with the state visible rather than assumed.
     *
     * The window has no notification surface of its own and closes moments later, which is why the
     * console is where this goes. `initRepository` is otherwise the very same call the rail's
     * Enable button makes, including the identity resolution, so a project versioned here is
     * indistinguishable from one versioned a minute later by hand.
     */
    private static async enableVersionControl(projectPath: string): Promise<string | null> {
        try {
            // Its own message rather than the backend's "Enable version control", which describes
            // an act this author never performed - they made a project and it was versioned from
            // the start. This is the last row of the history forever, so it should say what
            // happened. Not localized: a revision message is repository DATA, read by other
            // clients and by this project's collaborators, not this window's chrome.
            // Imported rather than written here: the rail recognises Studio's own sentences to read
            // them back in the author's language, and this one being a literal in the wizard is how
            // every project created through it got an English line at the bottom of its history.
            const result = await getInterface().vcs.initRepository(projectPath, {
                message: VCS_PROJECT_CREATED_MESSAGE,
            });
            if (!result.success) {
                console.warn("[Wizard] Project created, but version control could not be enabled:", result.error);
                return result.error ?? "";
            }
            return null;
        } catch (error) {
            console.warn("[Wizard] Project created, but version control could not be enabled:", error);
            return error instanceof Error ? error.message : String(error);
        }
    }

    static isDir(dest: Readonly<string[]>): boolean {
        return dest.at(-1)!.endsWith("/");
    }

    static resolve(base: string, dest: Readonly<string[]>): string {
        return join(base, ...dest);
    }

    static isFile(dest: Readonly<string[]>): boolean {
        return !dest.at(-1)!.endsWith("/");
    }

    static dirName(dest: Readonly<string[]>): string | null {
        if (dest.length <= 1) {
            return null;
        }
        return dest.slice(0, -1).join("/");
    }

    /**
     * Validate project data before creation
     */
    static validateProjectData(projectData: ProjectData): { isValid: boolean; errors: string[] } {
        const errors: string[] = [];

        if (!projectData.name.trim()) {
            errors.push(translate("wizard.validation.nameRequired"));
        }

        if (!projectData.appId.trim()) {
            errors.push(translate("wizard.project.appIdRequired"));
        }

        if (!projectData.location.trim()) {
            errors.push(translate("wizard.validation.locationRequired"));
        }

        if (!projectData.template) {
            errors.push(translate("wizard.validation.templateRequired"));
        }

        // Last line of defence for the one answer that cannot be corrected afterwards. The stage
        // step already refuses to be valid without it; this is what makes a future caller that
        // skips the steps fail loudly rather than write a project at 1280x720 by accident.
        if (!parseStageSize(projectData.resolution)) {
            errors.push(translate("wizard.validation.stageSizeRequired"));
        }

        return {
            isValid: errors.length === 0,
            errors
        };
    }
}

function getDesignSize(resolution: string): UISurfaceDesignSize {
    // The wizard cannot reach Create with an unusable size (the stage step clears it and the step
    // stops being valid), so the fallback is for a path that does not exist rather than a size
    // anybody chose - and it must still not be NaN, which is what `parseResolution` returns.
    return parseStageSize(resolution) ?? { ...DEFAULT_UI_SURFACE_SIZE };
}

/**
 * The `app` block a new project starts with.
 *
 * Only the parts the wizard has an answer for. Everything else in `ProjectAppConfiguration` is
 * absent on purpose: those fields default at read time, and writing today's defaults into every
 * project ever created would freeze them there - improving a default would never reach a project
 * that had already been made.
 */
function buildAppConfiguration(
    projectData: ProjectData,
    designSize: UISurfaceDesignSize,
): ProjectAppConfiguration {
    const sourceLocale = projectData.sourceLocale.trim();
    return {
        network: { ...DEFAULT_NETWORK_CONFIGURATION },
        // A new project types its dialogue in rather than snapping it on. Written as a starting
        // value rather than taken as the table's default, so that a project created before this
        // - and a player who has since turned it down - keeps the text they were reading.
        //
        // The whole table is written, which is the shape `app.preferences` has on disk
        // everywhere else; the rest of it is the defaults it would have read anyway.
        preferences: {
            ...normalizePlayerPreferences(undefined),
            textRevealDuration: NEW_PROJECT_TEXT_REVEAL_DURATION,
        },
        // Derived rather than asked. A project laid out taller than it is wide plays upright, and
        // a second control that agrees with the stage size in every case but the one where somebody
        // set them apart by accident is not a choice, it is a way to be inconsistent. The project
        // panel still offers `auto` for anyone who wants it.
        // Fit and crop anchor come from the defaults: a new project letterboxes, same as every
        // project that predates the setting, and cropping is a decision about the art that nobody
        // has made yet at wizard time.
        mobile: { ...DEFAULT_MOBILE_CONFIGURATION, orientation: stageOrientation(designSize) },
        // The source language only; targets are the localization panel's business. Absent when
        // there is none, which is what `sourceLocale: ""` means to every reader of this field.
        ...(isValidLocaleCode(sourceLocale)
            ? {
                localization: {
                    sourceLocale,
                    locales: [{ code: sourceLocale, displayName: localeAutonym(sourceLocale) }],
                },
            }
            : {}),
    };
}

function createId(): string {
    const context = globalThis as typeof globalThis & {
        crypto?: { randomUUID?: () => string };
    };
    const uuid = context.crypto?.randomUUID?.();
    if (uuid) {
        return uuid;
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
