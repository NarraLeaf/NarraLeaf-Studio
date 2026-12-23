import type { TranslationKey } from "@shared/i18n";
import type { DocumentSource } from "@shared/documents/documentSource";
import { i18nStore, translate } from "@/lib/i18n";
import { holdProjectWritesForReload } from "@/lib/app/writeFreeze";
import { pushProjectDocumentSource } from "@/lib/app/documentSource";
import { createProjectWorkingTreeSource } from "./DocumentStorage";
import { Service } from "../Service";
import { Services, type IWorkspaceReloadService, type WorkspaceContext } from "../services";
import { SaveStatusService, STORAGE_CONSOLE_CHANNEL } from "../autosave/SaveStatusService";
import { ConsoleService } from "./ConsoleService";
import { UIService } from "./UIService";
import { NotificationType } from "../ui/types";
// Type-only, all of them. The participants below are resolved from the registry at reload time, so
// this module names them without importing any of them as a value - which is what keeps a service
// that reloads every document out of every document service's import graph.
import type { AssetsService } from "./AssetsService";
import type { CharacterService } from "./CharacterService";
import type { ProjectService } from "./ProjectService";
import type { StoryService } from "../story/StoryService";
import type { LocalizationService } from "../localization/LocalizationService";
import type { VoiceService } from "../voice/VoiceService";
import type { UIDocumentService } from "../ui-editor/UIDocumentService";
import type { UIGraphService } from "../ui-editor/UIGraphService";
import type { HistoryService } from "../history/HistoryService";
import type { VariableRegistryService } from "../variables/VariableRegistryService";
import type { AudioTrackService } from "../audio/AudioTrackService";
import type { AppTagService } from "../appTag/AppTagService";
import type { DictionaryService } from "../dictionary/DictionaryService";
import type { StoryCommentsService } from "../storyComments/StoryCommentsService";
import type { TransformPresetService } from "../transformPreset/TransformPresetService";
import type { StoryCustomCommandService } from "../story/StoryCustomCommandService";
import { EventEmitter } from "../ui/EventEmitter";

/**
 * Why the working tree stopped being what the editors are showing.
 *
 * `thaw` is the first caller and `restore` is the second (the `vcs:working-tree-changed` event plan
 * §4.4 books as a V4 acceptance item, which is the same mechanism seen from the other end). They are
 * distinguished only for the console line: the work is identical, and it has to be, because the
 * failure being prevented is identical too.
 *
 * `revision` is the fourth and the one that is NOT about the working tree: the author has asked to
 * see a past version, so the editors re-read from that revision and the disk is not touched at all.
 * Told apart from `restore` on purpose - restore puts a past version ON the disk and then re-reads
 * the working tree, which is why it takes a checkpoint first and why browsing history does not
 * (browsing has zero side effects).
 */
export type WorkspaceReloadCause = "thaw" | "restore" | "external" | "revision";

export type WorkspaceReloadResult = {
    cause: WorkspaceReloadCause;
    /** Which version of the project the participants read. */
    origin: DocumentSource["origin"];
    /** Participant ids that re-read successfully. */
    reloaded: string[];
    /** Participants that did not, each keeping whatever it already held. Labels are already translated. */
    failures: { id: string; label: string; error: unknown }[];
};

/** View changes that must happen at the start of a particular reload pass. */
export type WorkspaceReloadTransition = {
    /** Equal keys for the same source can share one queued transition. */
    key?: string;
    /** Runs before an idle reload's write hold, so outstanding saves can finish. */
    prepare?: () => Promise<void>;
    /** Runs under the write hold immediately before the source is installed. */
    start: () => void;
};

type ReloadParticipant = {
    id: string;
    labelKey: TranslationKey;
    /**
     * Re-read this service's half of the working tree. Must read before it drops anything: throwing
     * has to leave the service with what it had, never with half a document.
     */
    reload: (ctx: WorkspaceContext) => Promise<void>;
};

/**
 * A participant that is not in Studio's source tree, so it cannot be in the table below.
 *
 * The only registrations today are plugin stores, through `app.services.workspace.registerReloader`.
 * A plugin keeps project data in memory exactly like a document service does - the Gallery's catalog
 * is a versioned file under `editor/services/` - and a plugin that never re-read would hit the very
 * failure this module exists to prevent: its pre-reload memory written over a restored working tree
 * by the next edit the author makes.
 *
 * `label` is already translated, because a plugin has no Studio translation key.
 */
export type ExternalReloadParticipant = {
    id: string;
    label: string;
    reload: () => Promise<void> | void;
};

/**
 * Everything that holds project data in memory, in the order it has to be re-read.
 *
 * **This list is the answer to "who participates?".** It is a static table rather than a runtime
 * registry precisely so the question can be answered by reading one place - a service that forgot to
 * register would be invisible, and the cost of a document service missing from a reload is that its
 * pre-reload memory gets written over the author's working tree.
 *
 * Order is not cosmetic:
 *
 *  - the project manifest first, because the localization and voice locale lists come out of it;
 *  - assets before characters and stories, because both of those re-take asset locks as they load;
 *  - the interface blueprints before the variable registry, which seeds itself from them on a project
 *    that predates the registry;
 *  - the dictionary last, because publishing it to the spellchecker states the project's source
 *    locale, which localization has to have re-read first.
 *
 * Absent on purpose: `PanelStateService`, `RecentColorsService`, the console and the notification
 * history. They live under `.nlstudio/`, are excluded from the repository by `isVersioned`, and are
 * not frozen either - the editor's own state is not the author's project.
 *
 * Plugin stores are absent for a different reason - they are not in this source tree at all - and are
 * handled by {@link ExternalReloadParticipant}, which runs after everything here.
 */
const RELOAD_PARTICIPANTS: readonly ReloadParticipant[] = [
    {
        id: "project",
        labelKey: "workspace.shell.save.stores.project",
        reload: async ctx => {
            await ctx.services.get<ProjectService>(Services.Project).reloadProjectConfig();
        },
    },
    {
        id: "assets",
        labelKey: "workspace.shell.save.stores.assets",
        reload: ctx => ctx.services.get<AssetsService>(Services.Assets).reloadFromDisk(),
    },
    {
        id: "characters",
        labelKey: "workspace.shell.save.stores.characters",
        reload: ctx => ctx.services.get<CharacterService>(Services.Character).reloadFromDisk(),
    },
    {
        id: "story",
        labelKey: "workspace.shell.save.stores.story",
        reload: ctx => ctx.services.get<StoryService>(Services.Story).reloadFromDisk(),
    },
    {
        id: "uiDocument",
        labelKey: "workspace.shell.save.stores.uiDocument",
        // `load()` re-reads and replaces outright - it is what project open calls - so there is
        // nothing to add here.
        reload: async ctx => {
            await ctx.services.get<UIDocumentService>(Services.UIDocument).load();
        },
    },
    {
        id: "uiGraph",
        labelKey: "workspace.shell.save.stores.uiGraph",
        reload: async ctx => {
            await ctx.services.get<UIGraphService>(Services.UIGraph).load();
        },
    },
    {
        id: "variables",
        labelKey: "workspace.shell.save.stores.variables",
        // `load()` clears the corrupt latch at its start (the H2b convention), so a registry that is
        // unreadable at reload time lands in the same "not loaded, refuses to save" state as at
        // project open instead of throwing through the reload.
        reload: async ctx => {
            await ctx.services.get<VariableRegistryService>(Services.VariableRegistry).load();
        },
    },
    {
        id: "audioTracks",
        labelKey: "workspace.shell.save.stores.audioTracks",
        // Same shape as `variables`: `load()` clears the corrupt latch at its start, so a track list
        // that is unreadable at reload time lands in the same "not loaded, refuses to save" state as
        // at project open rather than throwing through the reload.
        reload: async ctx => {
            await ctx.services.get<AudioTrackService>(Services.AudioTracks).load();
        },
    },
    {
        id: "appTags",
        labelKey: "workspace.shell.save.stores.appTags",
        // Same shape as `audioTracks`: `load()` clears the corrupt latch at its start, so a tag list
        // that is unreadable at reload time lands in the same "not loaded, refuses to save" state as
        // at project open rather than throwing through the reload.
        reload: async ctx => {
            await ctx.services.get<AppTagService>(Services.AppTags).load();
        },
    },
    {
        id: "localization",
        labelKey: "workspace.shell.save.stores.localization",
        reload: ctx => ctx.services.get<LocalizationService>(Services.Localization).reloadFromDisk(),
    },
    {
        id: "voice",
        labelKey: "workspace.shell.save.stores.voice",
        reload: ctx => ctx.services.get<VoiceService>(Services.Voice).reloadFromDisk(),
    },
    {
        id: "transformPresets",
        labelKey: "workspace.shell.save.stores.transformPresets",
        // Same shape as the palette and the word list: `load()` clears the corrupt latch at its
        // start, so a preset list that is unreadable at reload time lands in the same "not loaded,
        // refuses to save" state as at project open rather than throwing through the reload.
        reload: async ctx => {
            await ctx.services.get<TransformPresetService>(Services.TransformPreset).load();
        },
    },
    {
        id: "storyCommands",
        labelKey: "workspace.shell.save.stores.storyCommands",
        reload: async ctx => {
            await ctx.services.get<StoryCustomCommandService>(Services.StoryCustomCommands).load();
        },
    },
    {
        id: "dictionary",
        labelKey: "workspace.shell.save.stores.dictionary",
        // Last, and after `localization` specifically. `load()` re-publishes the project to the
        // spellchecker, and what it publishes is the source locale localization has just re-read -
        // reloaded any earlier and the checker would be told the version being replaced.
        //
        // Same shape as its siblings otherwise: `load()` clears the corrupt latch at its start, so a
        // word list that is unreadable at reload time lands in the same "not loaded, refuses to
        // save" state as at project open rather than throwing through the reload.
        reload: async ctx => {
            await ctx.services.get<DictionaryService>(Services.Dictionary).load();
        },
    },
    {
        id: "storyComments",
        labelKey: "workspace.shell.save.stores.storyComments",
        // Review threads only point at rows by id, so they can be re-read in any order.
        reload: async ctx => {
            await ctx.services.get<StoryCommentsService>(Services.StoryComments).load();
        },
    },
];

type WorkspaceReloadEvents = {
    reloaded: WorkspaceReloadResult;
};

/**
 * "The working tree is no longer what the editors are showing - drop what you hold and re-read."
 *
 * One signal with two callers. `WorkspaceFreezeService.thaw` is the first: a write refused by the
 * freeze latch is a no-op, so the service that tried it keeps the value in memory, and the next
 * successful save puts it on disk. Measured in the running app: a scene created while frozen never
 * reached the disk, then rode the first save after thawing there. Harmless while a freeze is manual -
 * memory holds the author's own work - and fatal for browsing history, where memory holds a PAST
 * revision and the first save after leaving writes it over the working tree. That is the loss the
 * gate exists to prevent, arriving one step later.
 *
 * The second caller is restore (`vcs:working-tree-changed`), where the
 * bytes on disk change under the editors without the renderer having written them. Same mechanism,
 * because it is the same failure; that is why this is a service and not a branch inside `thaw`.
 *
 * Three properties, each with a failure behind it:
 *
 *  - **Nothing is written while it runs.** Writes are held off at the boundary for the whole reload
 *    (`holdProjectWritesForReload`), which closes the window between "the freeze is gone" and "memory
 *    has been replaced" - a pending auto-save firing in there would write the bytes being discarded.
 *  - **Debts do not survive it.** Every saver abandons what it owes *before* anything is read, rather
 *    than flushing it: a debt owed from before the reload is owed on memory the reload throws away.
 *  - **A failure leaves the stale document, not half of one.** Each participant reads before it drops,
 *    each is isolated from the others, and what could not be re-read is named to the author.
 */
export class WorkspaceReloadService extends Service<WorkspaceReloadService> implements IWorkspaceReloadService {
    private readonly events = new EventEmitter<WorkspaceReloadEvents>();
    /** The last requested pass, which determines whether another request can share it. */
    private inFlight: {
        task: Promise<WorkspaceReloadResult>;
        origin: DocumentSource["origin"];
        transitionKey: string | null;
        preparation: { task: Promise<void>; finished: boolean } | null;
    } | null = null;
    private generation = 0;
    /** Participants from outside this source tree; see {@link ExternalReloadParticipant}. */
    private readonly external = new Map<string, ExternalReloadParticipant>();

    protected async init(ctx: WorkspaceContext, depend: (services: Service[]) => Promise<void>): Promise<void> {
        // The debt-dropping step goes through the saver registry, so it has to be up first.
        await depend([ctx.services.get<SaveStatusService>(Services.SaveStatus)]);
    }

    public override async dispose(_ctx: WorkspaceContext): Promise<void> {
        await this.whenIdle();
        this.inFlight = null;
        this.external.clear();
        this.events.clear();
    }

    /** Wait for the current queue, including requests appended while it is draining. */
    public async whenIdle(): Promise<void> {
        while (this.inFlight) {
            await this.inFlight.task.catch(() => undefined);
        }
    }

    /**
     * Add a participant that lives outside Studio's source tree, and get its removal back.
     *
     * Registering by id and replacing on a repeat keeps a plugin that reloads mid-session from
     * accumulating dead readers - the reload would then run against a store the plugin no longer
     * owns. The returned disposer only removes the registration it made, so a stale cleanup running
     * after a re-register cannot unhook the live one.
     */
    public registerReloader(participant: ExternalReloadParticipant): () => void {
        this.external.set(participant.id, participant);
        return () => {
            if (this.external.get(participant.id) === participant) {
                this.external.delete(participant.id);
            }
        };
    }

    /**
     * Drop every in-memory document and read it again from `source`.
     *
     * `source` defaults to the working tree, which is what every caller before the version view
     * meant. A revision source is installed at the read boundary for the whole pass, so the
     * participants below need no knowledge of it: `@/lib/app/documentSource` explains why the seam is
     * there rather than in nine services, and the short version is that documents also load lazily
     * afterwards, long past anything a reload could have threaded a parameter through.
     *
     * Two causes arriving together for the SAME version are coalesced: a thaw and the restore that
     * caused it must not read the disk twice or interleave two passes over the same services, and the
     * second caller wants the answer the first is already waiting for.
     *
     * Two causes for DIFFERENT versions are queued instead, and that distinction is load-bearing. The
     * pair that forces it is "leave the revision while entering it is still reading": coalesced, the
     * thaw would be handed the pass that is filling memory with the revision, and would then unfreeze
     * on top of it - a writable workspace holding a past version, which is precisely the loss the
     * freeze exists to prevent. Queued, the thaw's own pass runs afterwards and reads the working tree.
     */
    public reload(
        cause: WorkspaceReloadCause,
        source?: DocumentSource,
        transition?: WorkspaceReloadTransition,
    ): Promise<WorkspaceReloadResult> {
        const ctx = this.getContext();
        const resolved = source ?? createProjectWorkingTreeSource(ctx);
        const previous = this.inFlight;
        if (previous && sameOrigin(previous.origin, resolved.origin)
            && (!transition || (transition.key !== undefined && transition.key === previous.transitionKey))) {
            return previous.task;
        }
        const preparation = previous?.preparation ?? (transition?.prepare ? {
            task: Promise.resolve(),
            finished: false,
        } : null);
        if (!previous && preparation && transition?.prepare) {
            preparation.task = Promise.resolve().then(transition.prepare).finally(() => { preparation.finished = true; });
        }
        // Queued passes hold writes across the handover, but an initial save flush has to finish
        // before any of those holds can prevent its own writes.
        const takeHold = () => holdProjectWritesForReload(ctx.project.getConfig().projectPath);
        const queuedHold = previous
            ? preparation && !preparation.finished
                ? preparation.task.catch(() => undefined).then(takeHold)
                : Promise.resolve(takeHold())
            : undefined;
        const run = () => this.run(ctx, cause, resolved, transition, queuedHold, previous ? undefined : preparation?.task);
        const task = previous ? previous.task.then(run, run) : run();
        this.inFlight = { task, origin: resolved.origin, transitionKey: transition?.key ?? null, preparation };
        // Cleared on the settled view of the same work, so a rejected reload cannot leave the service
        // permanently claiming one is in flight - nor surface as an unhandled rejection here.
        void task.then(
            () => this.clearInFlight(task),
            () => this.clearInFlight(task),
        );
        return task;
    }

    /**
     * How many reloads this workspace has done. The editor area keys its tabs on it, so every open
     * tab re-resolves its subject after a reload; see {@link onReloaded}.
     */
    public getGeneration(): number {
        return this.generation;
    }

    /**
     * Fires once per reload, after that pass releases its write hold.
     *
     * Subscribed by the editor area, which is where the *other* half of this problem lives: an open
     * tab can name a scene, graph or asset that the re-read tree no longer contains - not
     * hypothetically, that is exactly what the measured repro leaves behind. Rather than teach one
     * resolver about every tab kind, the tabs are remounted, so each one re-runs the load it already
     * has and falls into the "not found" state it already renders.
     *
     * The comparison tabs subscribe too: they read their own two sides, so they are not remounted, and
     * the working-tree ones read again after a pass whose `origin` is the disk.
     */
    public onReloaded(handler: (result: WorkspaceReloadResult) => void): () => void {
        return this.events.on("reloaded", handler);
    }

    private clearInFlight(task: Promise<WorkspaceReloadResult>): void {
        if (this.inFlight?.task === task) {
            this.inFlight = null;
        }
    }

    private async run(
        ctx: WorkspaceContext,
        cause: WorkspaceReloadCause,
        source: DocumentSource,
        transition?: WorkspaceReloadTransition,
        queuedHold?: Promise<() => void>,
        preparation?: Promise<void>,
    ): Promise<WorkspaceReloadResult> {
        const projectPath = ctx.project.getConfig().projectPath;
        let release: (() => void) | undefined;
        let releaseSource: () => void = () => undefined;
        const reloaded: string[] = [];
        const failures: WorkspaceReloadResult["failures"] = [];

        try {
            if (preparation) await preparation;
            if (queuedHold) release = await queuedHold;
            release ??= holdProjectWritesForReload(projectPath);
            transition?.start();
            // Re-entrant with the hold a version view keeps after this pass finishes.
            releaseSource = pushProjectDocumentSource(projectPath, source);
            // Before anything is read, and awaited: on a project with a remote this is where the
            // network wait happens, and a participant reading one path at a time afterwards would pay
            // it nine times over (docs/version-control.md §6). The working tree's prewarm does
            // nothing, so this costs a resolved promise in the ordinary case.
            await source.prewarm();
            await ctx.services.get<SaveStatusService>(Services.SaveStatus).prepareForReload();
            this.dropUndoHistories(ctx);

            // Studio's own documents first, then anything a plugin owns: a plugin store may name a
            // scene or an asset, so it re-reads against a tree that has already been replaced rather
            // than against half of one.
            const participants: { id: string; label: string; reload: () => Promise<void> | void }[] = [
                ...RELOAD_PARTICIPANTS.map(participant => ({
                    id: participant.id,
                    label: translate(participant.labelKey),
                    reload: () => participant.reload(ctx),
                })),
                ...this.external.values(),
            ];

            for (const participant of participants) {
                try {
                    await participant.reload();
                    reloaded.push(participant.id);
                } catch (error) {
                    failures.push({ id: participant.id, label: participant.label, error });
                    this.logStorage("error", translate("workspace.shell.reload.consoleFailed", {
                        label: participant.label,
                        error: String((error as Error)?.message ?? error),
                    }));
                }
            }
        } finally {
            // The source is released before the hold: a tab that remounts and reads must see whatever
            // the caller holding the view has installed, not this pass's borrowed copy - and for a
            // working-tree reload there is nothing installed either way.
            releaseSource();
            // Before the event and generation bump; a queued pass may still hold project writes.
            release?.();
        }

        this.generation += 1;
        const result: WorkspaceReloadResult = { cause, origin: source.origin, reloaded, failures };
        this.logStorage(failures.length > 0 ? "error" : "success", translate("workspace.shell.reload.console", {
            cause,
            count: String(reloaded.length),
        }));
        if (failures.length > 0) {
            this.reportFailures(failures);
        }
        this.events.emit("reloaded", result);
        return result;
    }

    /**
     * Throw away the undo stacks.
     *
     * They are the one other place holding pre-reload documents: an undo snapshot taken before the
     * re-read is a whole `UIDocument` (or blueprint) from the version that is no longer on disk, and
     * one Ctrl+Z would write it back - the same loss as a stale auto-save, through a different door.
     * Losing the ability to undo across a reload is the correct trade: there is nothing coherent to
     * undo *to*.
     *
     * One call, because there is one owner. This used to name the two services that happened to
     * keep stacks, which meant every editor that grew its own undo afterwards (story scenes, story
     * motion, audio markers) kept a pre-reload snapshot this method did not know about.
     */
    private dropUndoHistories(ctx: WorkspaceContext): void {
        try {
            ctx.services.get<HistoryService>(Services.History).clearAll();
        } catch (error) {
            console.warn("[WorkspaceReload] could not clear the undo history", error);
        }
    }

    /**
     * One sticky notice naming what could not be re-read.
     *
     * Sticky and not silent: the author is looking at a panel whose contents are from before the
     * reload, and a stale document that says nothing about being stale is how the next save becomes a
     * surprise.
     */
    private reportFailures(failures: WorkspaceReloadResult["failures"]): void {
        const notifications = this.getNotifications();
        if (!notifications) {
            return;
        }
        notifications.showSticky({
            type: NotificationType.Error,
            message: translate("workspace.shell.reload.failedTitle"),
            detail: translate("workspace.shell.reload.failedDetail", {
                stores: i18nStore.getTranslator().formatList(failures.map(failure => failure.label), { style: "narrow" }),
            }),
        });
    }

    private logStorage(level: "error" | "success", message: string): void {
        try {
            this.getContext().services.get<ConsoleService>(Services.Console)
                .log(STORAGE_CONSOLE_CHANNEL, level, message, { source: "Storage" });
        } catch {
            // Reporting a reload must never be the reason one throws - during teardown the console
            // service can already be gone.
        }
    }

    private getNotifications(): UIService["notifications"] | null {
        try {
            return this.getContext().services.get<UIService>(Services.UI).notifications;
        } catch {
            return null;
        }
    }
}

/**
 * Whether two passes would read the same version of the project.
 *
 * A structural comparison rather than object identity: the version view and the reload it starts pass
 * the same instance, but a caller that rebuilt an equivalent source for the same revision means the
 * same thing and must not be queued behind it.
 */
function sameOrigin(a: DocumentSource["origin"], b: DocumentSource["origin"]): boolean {
    if (a.kind !== b.kind) {
        return false;
    }
    return a.kind !== "revision" || b.kind !== "revision" || a.revision === b.revision;
}
