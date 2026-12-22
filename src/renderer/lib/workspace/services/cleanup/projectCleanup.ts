/**
 * Project clean-up: what piles up in a project and no single place takes away.
 *
 * Only that. Framing every avatar and formatting every blueprint were rows here too; both are work
 * rather than debris, and each has its own place - the Characters panel and the canvas.
 *
 * Every task here reuses the thing that does the same job one item at a time, so a clean-up and the
 * per-item gesture can never disagree:
 *
 *  - Unused assets are the ones `assets/unused` reports, asked through the delete guard itself
 *    (`AssetsService.findAssetReferences`), and then of the stored documents as text.
 *  - The project cache is what `docs/caches.md` lists as derived: deleting it costs time, never work.
 *  - Orphaned comments are the ones the Comments panel lists under "row not found".
 *  - Orphaned translations are the ones `localization/orphan` counts, narrowed to lines that are gone:
 *    a line that is only disabled is still in the script, and turning it back on should find its
 *    translations where they were.
 *
 * Each write lands where the per-item gesture's write lands, so it undoes the same way: a blueprint
 * on its own editor's stack, the assets and the comments as one step each of the project's. Translations are the
 * exception, as they are in the translation table: nothing there can bring a deleted one back.
 *
 * Comments in English per project convention.
 */

import type { Blueprint, BlueprintDocument, BlueprintGraphIr } from "@shared/types/blueprint/document";
import { BLUEPRINT_NODE_TYPE_LOCAL_DECLARE_VAR } from "@shared/types/blueprint/graph";
import type { StoryDocument } from "@shared/types/story";
import type { StoryCommentThread } from "@shared/types/storyComments";
import { blueprintNodeRegistry } from "@/lib/ui-editor/blueprint-nodes";
import type { BlueprintNodeRole } from "@/lib/ui-editor/blueprint-nodes/types";
import { indexStoryTextLines } from "@/lib/lint/rules/text/textSegments";
import { ownerRefToIndexKey } from "../ui-editor/blueprint/ownerKeys";
import { Services, type WorkspaceContext } from "../services";
import type { UIGraphService } from "../ui-editor/UIGraphService";
import type { LocalBlueprintService } from "../ui-editor/LocalBlueprintService";
import type { StoryService } from "../story/StoryService";
import type { StoryCommentsService } from "../storyComments/StoryCommentsService";
import type { LocalizationService } from "../localization/LocalizationService";
import type { AssetsService } from "../core/AssetsService";
import type { AssetType } from "../assets/assetTypes";
import type { AssetSource } from "../assets/types";
import type { Asset } from "../assets/types";
import type { ReferenceGapReason } from "../references/referenceModel";
import type { FileSystemService } from "../core/FileSystem";
import type { ProjectService } from "../core/ProjectService";
import type { BuildService } from "../core/BuildService";
import type { PreviewService } from "../core/PreviewService";
import { translate } from "@/lib/i18n/store";
import { ProjectNameConvention } from "../../project/nameConvention";

// ── Tasks ────────────────────────────────────────────────────────────────────────────────────────

export const PROJECT_CLEANUP_TASKS = [
    "projectCache",
    "unusedAssets",
    "danglingNodes",
    "orphanComments",
    "orphanTranslations",
] as const;

export type ProjectCleanupTask = (typeof PROJECT_CLEANUP_TASKS)[number];

/**
 * An asset nothing was found to use. `inDoubt` when a blueprint picks an asset of its kind while the
 * game runs, by a name no document writes down: it may be the one, which only the author can say.
 */
export type UnusedAsset = { id: string; name: string; inDoubt: boolean };

/** What each task would touch, counted before anything is written. */
export type ProjectCleanupScan = {
    /** Bytes of derived files on disk, and whether a build or a preview is using them right now. */
    projectCache: { bytes: number; busy: boolean };
    /**
     * Assets nothing uses, sorted by name, those in doubt last. `withheld` when some kinds could not be
     * looked into at all - something would not open - and were left out of the list.
     */
    unusedAssets: { assets: UnusedAsset[]; withheld: boolean };
    danglingNodes: { nodes: number };
    orphanComments: { threads: number };
    orphanTranslations: { units: number };
    /** Stories that would not open. While there is one, neither orphan count can be trusted. */
    unreadableStories: string[];
};

/** What a run did, task by task. A task that was not selected is absent. */
export type ProjectCleanupOutcome = Partial<Record<ProjectCleanupTask, number>>;

// ── Blueprints ───────────────────────────────────────────────────────────────────────────────────

/**
 * Roles a node can have and still do nothing when nothing is wired to it. Heads, entries and returns
 * are where a graph starts or ends, so an unwired one is a graph waiting to be written, not debris;
 * comments are never wired at all.
 */
const INERT_WHEN_UNWIRED: ReadonlySet<BlueprintNodeRole> = new Set<BlueprintNodeRole>([
    "normal",
    "reroute",
    "dataLiteral",
    "elementLiteral",
    "imageAssetLiteral",
]);

/**
 * Nodes that matter without a wire: a declared local is found by the reads and writes that name it,
 * so an unwired declaration is what keeps those working.
 */
const KEPT_WHEN_UNWIRED: ReadonlySet<string> = new Set([BLUEPRINT_NODE_TYPE_LOCAL_DECLARE_VAR]);

/** Every graph a blueprint holds: its event layers and its functions. Script layers have none. */
function graphsOf(blueprint: Blueprint): BlueprintGraphIr[] {
    const graphs: BlueprintGraphIr[] = [];
    for (const layer of Object.values(blueprint.graphs?.events ?? {})) {
        if (layer.graph && !layer.script) graphs.push(layer.graph);
    }
    for (const fn of Object.values(blueprint.graphs?.functions ?? {})) {
        if (fn.graph) graphs.push(fn.graph);
    }
    return graphs;
}

/**
 * Nodes with no wire in or out whose role says they cannot run or feed anything on their own.
 *
 * A node whose type is not registered - its plugin is off - is never counted: its definition is what
 * says whether it is inert, and the plugin coming back would find it gone.
 */
export function danglingBlueprintNodeIds(graph: BlueprintGraphIr): string[] {
    const wired = new Set<string>();
    for (const edge of graph.edges ?? []) {
        wired.add(edge.from.nodeId);
        wired.add(edge.to.nodeId);
    }
    return Object.values(graph.nodes ?? {})
        .filter(node => {
            if (wired.has(node.id) || KEPT_WHEN_UNWIRED.has(node.type) || !blueprintNodeRegistry.get(node.type)) return false;
            const role = blueprintNodeRegistry.resolveCatalogEntryForNode(node.type, node.params).role ?? "normal";
            return INERT_WHEN_UNWIRED.has(role);
        })
        .map(node => node.id);
}

/** A copy of the blueprint without its dangling nodes, and how many went; null when none did. */
export function withoutDanglingNodes(blueprint: Blueprint): { blueprint: Blueprint; removed: number } | null {
    const next = structuredClone(blueprint);
    let removed = 0;
    for (const graph of graphsOf(next)) {
        for (const id of danglingBlueprintNodeIds(graph)) {
            delete graph.nodes![id];
            removed += 1;
        }
    }
    return removed > 0 ? { blueprint: next, removed } : null;
}

function liveBlueprintDocument(ctx: WorkspaceContext): BlueprintDocument {
    return ctx.services.get<UIGraphService>(Services.UIGraph).getDocument().blueprintDocument;
}

/**
 * Put a changed blueprint back: one step of undo on its own editor's stack, the stack the editor
 * itself records on, so the author undoes it from the blueprint they are looking at.
 */
function commitBlueprint(ctx: WorkspaceContext, blueprint: Blueprint): void {
    const graph = ctx.services.get<UIGraphService>(Services.UIGraph);
    const local = ctx.services.get<LocalBlueprintService>(Services.LocalBlueprint);
    local.runBlueprintHistoryTransaction(
        blueprint.id,
        () => graph.applyGraphMutation(document => {
            document.blueprintDocument.blueprints[blueprint.id] = structuredClone(blueprint);
        }),
        { ownerKey: ownerRefToIndexKey(blueprint.owner) },
    );
}

// ── Stories ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Every story of the project, and the names of the ones that would not open.
 *
 * A row or a line counts as gone when it is in no story, which can only be said once every story has
 * been read: one that could not be is where the row may still be.
 */
async function loadedStories(ctx: WorkspaceContext): Promise<{
    stories: { name: string; document: StoryDocument }[];
    unreadable: string[];
}> {
    const service = ctx.services.get<StoryService>(Services.Story);
    await service.loadAllStories();
    const stories: { name: string; document: StoryDocument }[] = [];
    const unreadable: string[] = [];
    for (const entry of service.listStories()) {
        const document = service.getLoadedStoryDocument(entry.id);
        if (document) {
            stories.push({ name: entry.name, document });
        } else {
            unreadable.push(entry.name);
        }
    }
    return { stories, unreadable };
}

/** Every row of every scene, disabled ones included: a comment on a switched-off row still has its row. */
function storyBlockIds(stories: readonly { document: StoryDocument }[]): Set<string> {
    const ids = new Set<string>();
    for (const { document } of stories) {
        for (const scene of Object.values(document.scenes)) {
            for (const blockId of Object.keys(scene.blocks)) ids.add(blockId);
        }
    }
    return ids;
}

/** Threads whose row is in no story, as the Comments panel decides it: by block id, anywhere. */
export function orphanCommentThreadIds(threads: readonly StoryCommentThread[], blockIds: ReadonlySet<string>): string[] {
    return threads.filter(thread => !blockIds.has(thread.blockId)).map(thread => thread.id);
}

/**
 * Story-line units whose line is in no story at all.
 *
 * Narrower than `orphanTranslationUnitIds`, which also counts lines that are disabled: the table
 * offers those for deletion one language at a time, with the line beside each, but a clean-up of the
 * whole project should not take the translations of a line the author only switched off.
 */
export function missingLineTranslationUnitIds(units: Readonly<Record<string, unknown>>, lineIds: ReadonlySet<string>): string[] {
    return Object.keys(units).filter(unitId => !unitId.includes(":") && !lineIds.has(unitId));
}

// ── Project cache ────────────────────────────────────────────────────────────────────────────────

/**
 * Derived directories a build or a preview writes into `.nlstudio/`, beside things that are not
 * derived: `build/last-run.json` is the record the dashboard reads, and `preview/userData` holds the
 * preview's saves, which "Reset player data" is the one place to clear.
 */
const DERIVED_RUN_DIRECTORIES: readonly (readonly string[])[] = [
    [".nlstudio", "build", "staging"],
    [".nlstudio", "build", "staging-web"],
    [".nlstudio", "build", "patch"],
    [".nlstudio", "build", "patch-baseline"],
    [".nlstudio", "build", "dlc"],
    [".nlstudio", "preview", "app"],
];

function cacheDirectories(ctx: WorkspaceContext): string[] {
    return [
        ctx.project.resolve(ProjectNameConvention.EditorThumbnailCache),
        ...DERIVED_RUN_DIRECTORIES.map(segments => ctx.project.resolve(segments)),
    ];
}

/** A build or a preview is reading and writing these directories. */
function cacheBusy(ctx: WorkspaceContext): boolean {
    if (ctx.services.get<BuildService>(Services.Build).isBuilding()) return true;
    const preview = ctx.services.get<PreviewService>(Services.Preview).getStatus();
    return preview !== "idle" && preview !== "error";
}

async function cacheBytes(ctx: WorkspaceContext): Promise<number> {
    const fs = ctx.services.get<FileSystemService>(Services.FileSystem);
    let total = 0;
    for (const directory of cacheDirectories(ctx)) {
        const exists = await fs.isDirExists(directory);
        if (!exists.ok || !exists.data) continue;
        const size = await fs.directorySize(directory);
        if (size.ok && size.data) total += size.data.totalBytes;
    }
    return total;
}

async function clearCache(ctx: WorkspaceContext): Promise<number> {
    const bytes = await cacheBytes(ctx);
    const fs = ctx.services.get<FileSystemService>(Services.FileSystem);
    // Thumbnails through the service that draws them, so its memory of which ones exist goes too.
    await ctx.services.get<AssetsService>(Services.Assets).clearThumbnailCache();
    for (const segments of DERIVED_RUN_DIRECTORIES) {
        const directory = ctx.project.resolve(segments);
        const exists = await fs.isDirExists(directory);
        if (exists.ok && exists.data) await fs.deleteDir(directory);
    }
    return bytes;
}

// ── Scan and run ─────────────────────────────────────────────────────────────────────────────────

/**
 * Every document under `editor/`, as text; `editor/cache` holds nothing the author wrote. One that
 * will not read stops the clean-up, since what it uses would read as used by nothing.
 */
async function editorDocumentTexts(ctx: WorkspaceContext): Promise<string[]> {
    const fs = ctx.services.get<FileSystemService>(Services.FileSystem);
    const texts: string[] = [];
    const walk = async (segments: string[]): Promise<void> => {
        const listed = await fs.list(ctx.project.resolve(segments));
        if (!listed.ok) throw new Error(listed.error.message);
        for (const entry of listed.data) {
            const child = [...segments, entry.fileName];
            if (entry.type === "directory") {
                if (child.join("/") !== "editor/cache") await walk(child);
            } else if (entry.fileName.endsWith(".json")) {
                const read = await fs.read(ctx.project.resolve(child), "utf-8");
                if (!read.ok) throw new Error(read.error.message);
                texts.push(read.data);
            }
        }
    };
    await walk(["editor"]);
    return texts;
}

/** Gaps left by a node that picks its asset while the game runs, rather than by something unread. */
const PICKED_WHILE_RUNNING: ReadonlySet<ReferenceGapReason> = new Set<ReferenceGapReason>(["computedAssetPin", "unknownNodeType"]);

/**
 * Every asset of the library that nothing in the project uses.
 *
 * Asked one type at a time, because what the index could not read only casts doubt on the types it
 * could be hiding: a picture chosen by a computed name leaves the sounds in no doubt at all. That doubt
 * is the author's to settle, so those are listed as such; a gallery picks its pictures this way, and
 * leaving the kind out would leave most projects with nothing listed. A document that would not open is
 * different - what it uses is not known to be anything - and its kinds are left out.
 *
 * Every document of the project is then searched for the ids as text: a field the index does not know
 * reads as "nothing uses this", and this is the call that would delete what it uses.
 */
async function findUnusedAssets(
    ctx: WorkspaceContext,
    stories: readonly { document: StoryDocument }[],
): Promise<{ assets: { asset: Asset<AssetType, AssetSource>; inDoubt: boolean }[]; withheld: boolean }> {
    const service = ctx.services.get<AssetsService>(Services.Assets);
    // What is open, for an edit not on disk yet, and what is on disk, for everything else.
    const stored = [
        JSON.stringify([
            stories.map(story => story.document),
            ctx.services.get<UIGraphService>(Services.UIGraph).getDocument(),
            ctx.services.get<ProjectService>(Services.Project).getProjectConfig(),
        ]),
        ...await editorDocumentTexts(ctx),
    ];
    const assets: { asset: Asset<AssetType, AssetSource>; inDoubt: boolean }[] = [];
    let withheld = false;
    for (const [type, bucket] of Object.entries(service.getAssets())) {
        const all = Object.values(bucket ?? {}) as Asset<AssetType, AssetSource>[];
        if (all.length === 0) continue;
        const report = await service.findAssetReferences(all.map(asset => asset.id), [type as AssetType]);
        if (!report.checked && !(report.gaps?.length && report.gaps.every(gap => PICKED_WHILE_RUNNING.has(gap.reason)))) {
            withheld = true;
            continue;
        }
        assets.push(...all
            .filter(asset => !report.references.has(asset.id) && !stored.some(text => text.includes(asset.id)))
            .map(asset => ({ asset, inDoubt: !report.checked })));
    }
    return { assets, withheld };
}

export async function scanProjectCleanup(ctx: WorkspaceContext): Promise<ProjectCleanupScan> {
    const blueprints = Object.values(liveBlueprintDocument(ctx).blueprints);
    const { stories, unreadable } = await loadedStories(ctx);
    const blockIds = storyBlockIds(stories);
    const lineIds = new Set(indexStoryTextLines(stories).keys());

    const localization = ctx.services.get<LocalizationService>(Services.Localization);
    const locales = await localization.loadAllDocuments();
    const orphanUnits = locales.reduce(
        (sum, locale) => sum + missingLineTranslationUnitIds(localization.unitsOf(locale) ?? {}, lineIds).length,
        0,
    );

    const unused = await findUnusedAssets(ctx, stories);

    return {
        projectCache: { bytes: await cacheBytes(ctx), busy: cacheBusy(ctx) },
        unusedAssets: {
            assets: unused.assets
                .map(({ asset, inDoubt }) => ({ id: asset.id, name: asset.name, inDoubt }))
                .sort((a, b) => Number(a.inDoubt) - Number(b.inDoubt) || a.name.localeCompare(b.name)),
            withheld: unused.withheld,
        },
        danglingNodes: { nodes: blueprints.reduce((sum, blueprint) => sum + (withoutDanglingNodes(blueprint)?.removed ?? 0), 0) },
        orphanComments: {
            threads: orphanCommentThreadIds(ctx.services.get<StoryCommentsService>(Services.StoryComments).listThreads(), blockIds).length,
        },
        orphanTranslations: { units: orphanUnits },
        unreadableStories: unreadable,
    };
}

/**
 * Run the selected tasks.
 *
 * Everything is read again here rather than taken from the scan, which the author may have looked at
 * for a while: an edit made meanwhile is what gets cleaned. `chosenAssets` are the ids the author
 * ticked, and the most this deletes: an asset the same run stops using - its node was unwired - was not
 * on that list, and is there the next time.
 */
export async function runProjectCleanup(
    ctx: WorkspaceContext,
    tasks: ReadonlySet<ProjectCleanupTask>,
    chosenAssets: ReadonlySet<string>,
): Promise<ProjectCleanupOutcome> {
    const outcome: ProjectCleanupOutcome = {};
    const wants = (task: ProjectCleanupTask) => tasks.has(task);

    if (wants("danglingNodes")) {
        let nodes = 0;
        for (const blueprint of Object.values(liveBlueprintDocument(ctx).blueprints)) {
            const pruned = withoutDanglingNodes(blueprint);
            if (pruned) {
                nodes += pruned.removed;
                commitBlueprint(ctx, pruned.blueprint);
            }
        }
        outcome.danglingNodes = nodes;
    }

    if (wants("orphanComments") || wants("orphanTranslations")) {
        const { stories, unreadable } = await loadedStories(ctx);
        if (unreadable.length > 0) {
            throw new Error(translate("actions.cleanup.storyUnreadable", { story: unreadable[0] }));
        }
        if (wants("orphanComments")) {
            const comments = ctx.services.get<StoryCommentsService>(Services.StoryComments);
            const blockIds = storyBlockIds(stories);
            const orphans = orphanCommentThreadIds(comments.listThreads(), blockIds);
            outcome.orphanComments = comments.deleteThreads(orphans);
        }
        if (wants("orphanTranslations")) {
            const localization = ctx.services.get<LocalizationService>(Services.Localization);
            const lineIds = new Set(indexStoryTextLines(stories).keys());
            let removed = 0;
            for (const locale of await localization.loadAllDocuments()) {
                const remove = missingLineTranslationUnitIds(localization.unitsOf(locale) ?? {}, lineIds);
                if (remove.length > 0) {
                    localization.applyUnitEdits(locale, { set: {}, remove });
                    removed += remove.length;
                }
            }
            outcome.orphanTranslations = removed;
        }
    }

    if (wants("unusedAssets")) {
        const { stories } = await loadedStories(ctx);
        const assets = (await findUnusedAssets(ctx, stories)).assets
            .map(entry => entry.asset)
            .filter(asset => chosenAssets.has(asset.id));
        outcome.unusedAssets = await ctx.services.get<AssetsService>(Services.Assets).deleteUnusedAssets(assets);
    }

    if (wants("projectCache") && !cacheBusy(ctx)) {
        outcome.projectCache = await clearCache(ctx);
    }

    return outcome;
}
