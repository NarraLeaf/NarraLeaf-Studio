import path from "path";
import { Logger } from "@shared/utils/logger";
import { refuseNewerProjectDocument, type ProjectDocumentGate } from "@shared/documents/newerSchema";
import {
    STORY_DOCUMENT_SCHEMA_VERSION,
    STORY_LIBRARY_INDEX_SCHEMA_VERSION,
    type StoryDocument,
    type StoryLibraryIndex,
} from "@shared/types/story";
import { STORY_CUSTOM_COMMAND_SCHEMA_VERSION } from "@shared/types/story/customCommands";
import {
    STORY_CUSTOM_COMMANDS_DOCUMENT_PATH,
    customCommandLibrary,
    expandStoryCustomCommandsInDocument,
    normalizeStoryCustomCommandDocument,
    type StoryCustomCommandLibrary,
} from "@shared/story/customCommands";
import { UI_DOCUMENT_SCHEMA_VERSION, type UIDocument } from "@shared/types/ui-editor/document";
import { Fs } from "@shared/utils/fs";
import { isValidStoryId } from "@shared/utils/storyId";
import { normalizeVfxConfiguration, type VfxConfiguration } from "@shared/types/vfx";
import { weatherBakeKey } from "@shared/weather/bakeKey";
import { collectWeatherSpecs, weatherClipAssetId, type PackedWeatherClip } from "@shared/weather/stage";
import { readProjectConfigFromDir } from "../../utils/projectConfigFile";
import type { StudioTaskClaim } from "@shared/types/studioTask";
import { WeatherBakeOwner, type WeatherBakeManager } from "./WeatherBakeManager";

const logger = new Logger("WeatherBake");

export type WeatherPackBakeOptions = {
    /** How many threads may draw, or `null` to read the machine. The author's setting, resolved. */
    threads: number | null;
    /**
     * Handed a function that abandons the bake, before it begins.
     *
     * The twin of `CompileWorkerHooks.onStart`, and it exists for the window that hook cannot cover:
     * the clips are produced before the compile worker is forked, so for the length of a bake the
     * caller's `worker.kill()` has nothing to kill.
     */
    onStart?: (abandon: () => void) => void;
};

/**
 * Produce every weather clip a project's stories ask for, so the pack can carry them.
 *
 * ## Why this runs before the compile rather than inside it
 *
 * The story compiler runs inside the shipped game. By the time a `/vfx snow` row is compiled there
 * is no encoder to reach and no project to read - which is exactly why the clip has to be a file the
 * package already holds, addressed by an id the game can compute for itself.
 *
 * So the work is split at the only seam that can carry it: this produces the clips and hands the
 * packer a list; {@link weatherClipAssetId} is what makes the two ends agree on the name. Both sides
 * derive it from the same spec, so neither can ship a file the other will not ask for.
 *
 * ## Why it reads the project rather than the assembled bundle
 *
 * The bundle is assembled inside the compile worker, and a bake needs the main process (it spawns an
 * encoder). Reading the authored documents here answers the same question a row earlier: the clips a
 * variant does not ship are simply never copied, which costs a bake nobody watches rather than a
 * second pipeline for the same fact.
 *
 * Never throws. A clip that could not be produced is logged and left out, and the compile reports it
 * as a story diagnostic on the row that wanted it - a scene that plays without weather rather than a
 * build that refuses over an overlay.
 *
 * ## Why the ask is claimed
 *
 * Because a build can be cancelled, and this runs before the compile worker exists - so the caller's
 * usual cancel, which is to kill that worker, has nothing to kill yet. An **unclaimed** task is
 * immune to `supersede` by design ("a caller saying it has moved on is not a caller speaking for
 * everybody else"), so submitting anonymously here made the encoder unstoppable: an author who
 * pressed Cancel watched the build report itself cancelled while the clip kept encoding. A claim is
 * what gives the cancel something to let go of, and it still cannot stop a clip Dev Mode is waiting
 * on, because that session's own claim keeps it alive.
 */
export async function bakeWeatherClipsForPack(
    manager: WeatherBakeManager,
    projectPath: string,
    options: WeatherPackBakeOptions,
): Promise<PackedWeatherClip[]> {
    // A fresh owner per compile rather than one per project: two of these must never retire each
    // other, and unlike the pre-baker there is no sense in which a later ask replaces an earlier one.
    // A preview and a build of the same project are two asks, and both want their clips.
    const claim: StudioTaskClaim = { owner: WeatherBakeOwner.pack(), attempt: "1" };
    let abandoned = false;
    options.onStart?.(() => {
        abandoned = true;
        manager.abandon(claim);
    });
    if (abandoned) {
        return [];
    }
    const uidoc = await readJson<UIDocument>(
        path.join(projectPath, "editor", "ui", "uidoc.json"),
        {
            kind: "uiDocument",
            subject: "editor/ui/uidoc.json",
            supportedVersion: UI_DOCUMENT_SCHEMA_VERSION,
        },
    );
    const specs = collectWeatherSpecs(
        await readStories(projectPath),
        uidoc ?? undefined,
        await readVfxConfiguration(projectPath),
    );
    if (specs.length === 0 || abandoned) {
        return [];
    }

    // `final`, and not from a setting. What this function produces is what a player receives, so the
    // one tier a preference could offer it is the one it must never use - and a preview is on this
    // path too, deliberately: a preview exists to show the author what they are about to ship.
    const outcome = await manager.ensure({
        projectRoot: projectPath,
        specs,
        priority: "blocking",
        quality: "final",
        threads: options.threads,
        claim,
    }, { cancelled: () => abandoned });
    if (abandoned) {
        return [];
    }
    const clips: PackedWeatherClip[] = [];
    for (const spec of specs) {
        const key = weatherBakeKey(spec);
        const clipPath = outcome.paths.get(key);
        if (clipPath) {
            clips.push({ id: weatherClipAssetId(spec), path: clipPath });
        } else {
            logger.warn(`Weather clip ${key} was not produced, so this build carries no clip for it: ${outcome.failures.get(key) ?? "unknown reason"}`);
        }
    }
    return clips;
}

/**
 * Every story the project holds, read off disk.
 *
 * The authored documents rather than a folded bundle, for the same reason the variant preflight
 * reads them: a fold drops scenes, and a clip dropped here would be missing from a package that
 * still reaches the row.
 *
 * With the project's own story commands written out, as the bundle holds them: a `/vfx` row inside a
 * custom command is in no scene until the call is expanded, and the packer looks for its clip.
 */
async function readStories(projectPath: string): Promise<StoryDocument[]> {
    const index = await readJson<StoryLibraryIndex>(
        path.join(projectPath, "editor", "story", "index.json"),
        {
            kind: "storyIndex",
            subject: "editor/story/index.json",
            supportedVersion: STORY_LIBRARY_INDEX_SCHEMA_VERSION,
        },
    );
    const entries = Array.isArray(index?.stories) ? index.stories : [];
    const customCommands = await readCustomCommands(projectPath);
    const stories: StoryDocument[] = [];
    const seen = new Set<string>();
    for (const entry of entries) {
        if (!isValidStoryId(entry.id) || seen.has(entry.id)) {
            continue;
        }
        seen.add(entry.id);
        const document = await readJson<StoryDocument>(
            path.join(projectPath, "editor", "story", "stories", entry.id, "storydoc.json"),
            {
                kind: "story",
                subject: entry.name || entry.id,
                supportedVersion: STORY_DOCUMENT_SCHEMA_VERSION,
            },
        );
        if (document?.id === entry.id) {
            stories.push(expandStoryCustomCommandsInDocument(document, customCommands));
        }
    }
    return stories;
}

/** The project's own story commands. A project that has none keeps no file. */
async function readCustomCommands(projectPath: string): Promise<StoryCustomCommandLibrary> {
    const raw = await readJson<unknown>(
        path.join(projectPath, ...STORY_CUSTOM_COMMANDS_DOCUMENT_PATH.split("/")),
        {
            kind: "storyCommands",
            subject: STORY_CUSTOM_COMMANDS_DOCUMENT_PATH,
            supportedVersion: STORY_CUSTOM_COMMAND_SCHEMA_VERSION,
        },
    );
    return customCommandLibrary(raw ? normalizeStoryCustomCommandDocument(raw).commands : null);
}

/**
 * The frame rate this project bakes its screen effects at, read from the `.nlproj`.
 *
 * Read here rather than taken from the assembled bundle for the same reason the documents are: the
 * bundle is put together inside the compile worker, and this runs before it in the main process.
 * Both ends read the same file, which is what keeps the ids this produces and the ids the packer
 * narrows by from ever naming different clips.
 *
 * An unreadable project is the default rate rather than a refusal. The clips then baked are the
 * ones a project that never opened the setting asks for, which is what the packer will look for too.
 */
async function readVfxConfiguration(projectPath: string): Promise<VfxConfiguration> {
    try {
        const config = await readProjectConfigFromDir(projectPath);
        const app = config?.app && typeof config.app === "object" ? config.app as Record<string, unknown> : undefined;
        return normalizeVfxConfiguration(app?.vfx);
    } catch {
        return normalizeVfxConfiguration(undefined);
    }
}

/** Null for anything that is not there or will not parse: a project with no stories asks for no clips. */
/**
 * `gate` refuses a document a newer Studio wrote, between the parse and the first reader.
 *
 * Everything else here degrades to `null`, which is right for a file that is absent or damaged: a
 * missing story is a story this check has nothing to say about. A document from the future is the
 * opposite - it reads as a valid document with fields silently missing, so the answer would be
 * wrong rather than absent. That one is thrown, and it stops the build.
 */
async function readJson<T>(filePath: string, gate: ProjectDocumentGate): Promise<T | null> {
    const result = await Fs.read(filePath, "utf-8");
    if (!result.ok) {
        return null;
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(result.data);
    } catch {
        return null;
    }
    refuseNewerProjectDocument(parsed, gate);
    return parsed as T;
}
