import { beforeAll, describe, expect, it, vi } from "vitest";
import type { AgentCallResult } from "@shared/agent/protocol";
import type { StoryNoteBlock } from "@shared/types/story";
import type { BlueprintDocument } from "@shared/types/blueprint/document";
import { BLUEPRINT_DOCUMENT_SCHEMA_VERSION } from "@shared/types/blueprint/schema";
import { UI_DOCUMENT_SCHEMA_VERSION, type UIDocument, type UIElement, type UILayout } from "@shared/types/ui-editor/document";
import { commandI18nStore } from "@/lib/i18n";
import { ensureWidgetModulesRegistered } from "@/lib/ui-editor/widget-modules/registerBuiltinWidgetModules";
import { HistoryService } from "../history/HistoryService";
import { blueprintHistoryScope, projectHistoryScope, storySceneHistoryScope, uiSurfaceHistoryScope } from "../history/historyScopes";
import { Services } from "../services";
import { StoryService } from "../story/StoryService";
import { LocalBlueprintService } from "../ui-editor/LocalBlueprintService";
import { UIDocumentService } from "../ui-editor/UIDocumentService";
import { UIEditorHistoryService } from "../ui-editor/UIEditorHistoryService";
import { AgentFollowService, type AgentWriteTarget } from "./AgentFollowService";
import { AgentRefusal, type AgentToolContext, type AgentToolHandler } from "./agentCall";
import { storyApply, storyShow } from "./tools/storyTextTools";
import { chapterDelete, chapterRename, sceneCreate } from "./tools/storyTools";
import { uiApply, uiShow } from "./tools/uiTextTools";
import { blueprintApply, blueprintShow, commitBlueprints, ownerQueryOf } from "./tools/blueprintTools";
import { ownerRefToIndexKey, widgetMainOwnerKey } from "../ui-editor/blueprint/ownerKeys";
import { assertValidBlueprintDocument, BlueprintDocumentValidationError } from "../ui-editor/blueprint/documentValidation";
import { UIBlueprintLifecycleCoordinator } from "../ui-editor/UIBlueprintLifecycleCoordinator";
import { uiPatch } from "./tools/uiTools";
import { ensureCoreBlueprintNodes } from "@/lib/agent-core";
import { createMainBlueprint } from "../ui-editor/blueprint/blueprintFactories";
import { diagnosticsForRefusal, forAgent, withCanonicalCommandVocabulary } from "./tools/textFormat";
import { formatCarriedFindings } from "@/lib/story-cli/apply";
import { formatDiagnostics } from "@/lib/story-cli/check";

vi.mock("@/lib/app/writeFreeze", () => ({ getProjectWriteFreeze: () => null }));

/**
 * The `.story` and `.ui` write tools end to end over real services: show, edit the text, apply.
 * A write is one step of undo; a read the author has since overtaken is refused; a dry run writes
 * nothing; a header naming no scene is refused before anything is checked.
 */

const emptyBlueprints = (): BlueprintDocument => ({ schemaVersion: BLUEPRINT_DOCUMENT_SCHEMA_VERSION, blueprints: {}, ownerRecords: {}, meta: {} });

function note(id: string, value: string = id): StoryNoteBlock {
    return { id, kind: "note", parentId: null, childrenIds: [], payload: { text: { textId: `text-${id}`, value, role: "note" } } };
}

function element(id: string, type: string, parentId: string | null, childrenIds: string[], layout: Partial<UILayout> = {}, props?: Record<string, unknown>): UIElement {
    return {
        id,
        type,
        name: id,
        parentId,
        childrenIds,
        layout: { x: 0, y: 0, width: 100, height: 40, opacity: 1, visible: true, ...layout },
        ...(props ? { props } : {}),
    };
}

function interfaceDocument(): UIDocument {
    return {
        schemaVersion: UI_DOCUMENT_SCHEMA_VERSION,
        id: "doc",
        name: "Doc",
        surfaces: [
            { id: "page", name: "Title", host: "app", kind: "appSurface", designSize: { width: 1280, height: 720 }, rootElementId: "root" },
            { id: "other", name: "Other", host: "app", kind: "appSurface", designSize: { width: 1280, height: 720 }, rootElementId: "otherRoot" },
        ],
        elements: {
            root: element("root", "nl.root", null, ["title"], { width: 1280, height: 720 }),
            title: element("title", "nl.text", "root", [], { x: 10, y: 10 }, { text: "Hello" }),
            otherRoot: element("otherRoot", "nl.root", null, [], { width: 1280, height: 720 }),
        },
        components: [],
        meta: {},
    } as UIDocument;
}

function createHarness(options: { team?: { landed: boolean; refused: boolean } } = {}) {
    const history = new HistoryService();
    const story = new StoryService();
    const uidoc = new UIDocumentService();
    const uiHistory = new UIEditorHistoryService();
    const local = new LocalBlueprintService();
    const graphDocument = { blueprintDocument: emptyBlueprints() };
    let nextId = 0;
    const uuid = () => `00000000-0000-4000-8000-${(++nextId).toString(16).padStart(12, "0")}`;
    const ok = async () => ({ ok: true as const, data: undefined });
    const fs = {
        writeFileNoFollowOrCreate: vi.fn(ok),
        read: vi.fn(async () => ({ ok: false as const, error: { message: "missing", code: "ENOENT" } })),
        deleteFile: vi.fn(ok),
        deleteDir: vi.fn(ok),
        isFileExists: vi.fn(async () => ({ ok: true as const, data: false })),
        isDirExists: vi.fn(async () => ({ ok: true as const, data: true })),
        createDir: vi.fn(ok),
        mkdir: vi.fn(ok),
    };
    const context = {
        project: { resolve: (...parts: (string | string[])[]) => parts.flatMap(part => (Array.isArray(part) ? part : [part])).join("/") },
        services: {
            get(id: Services) {
                switch (id) {
                    case Services.History: return history;
                    case Services.FileSystem: return fs;
                    case Services.Uuid: return { generate: uuid };
                    case Services.Project: return { getProjectConfig: () => ({ metadata: { resolution: { width: 1280, height: 720 } } }) };
                    case Services.Story: return story;
                    case Services.UIDocument: return uidoc;
                    case Services.UIEditorHistory: return uiHistory;
                    case Services.UIGraph:
                        return {
                            getDocument: () => graphDocument,
                            applyGraphMutation: (mutator: (document: typeof graphDocument) => void) => mutator(graphDocument),
                            // Not a team project: nothing is sent, so there is nothing to wait for.
                            collectSinkWrites: <T,>(action: () => T) => ({ result: action(), sent: [] }),
                            sinkWritesLanded: () => true,
                            onGraphsChanged: () => () => undefined,
                        };
                    case Services.LocalBlueprint: return local;
                    case Services.UIBlueprintLifecycle: return { syncFromUidoc: () => undefined };
                    case Services.Assets: return { getAssets: () => ({}) };
                    case Services.Character: return { listCharacter: () => [] };
                    case Services.VariableRegistry: return { getRegistry: () => ({ schemaVersion: 1, entries: {} }) };
                    case Services.SaveSchema: return { getSchema: () => ({ schemaVersion: 1, fields: {} }) };
                    case Services.AudioTracks: return { listTracks: () => [] };
                    case Services.AppTags: return { listTags: () => [] };
                    case Services.AssetSets: return { listSets: () => [] };
                    case Services.Localization:
                        return { getKeysIfLoaded: () => undefined, loadKeys: async () => null, getConfiguration: () => ({ sourceLocale: "en", locales: [] }) };
                    case Services.TeamDocuments:
                        if (!options.team) throw new Error(`Unexpected service ${id}`);
                        // A team server answering every write the way `TeamDocumentsService.sendAndAwait` does.
                        return {
                            sendAndAwait: async (action: () => unknown) => ({ result: action(), ...options.team }),
                        };
                    default: throw new Error(`Unexpected service ${id}`);
                }
            },
        } as never,
        commandLineRun: false,
    } as never;
    history.setContext(context);
    story.setContext(context);
    uidoc.setContext(context);
    uiHistory.setContext(context);
    local.setContext(context);
    (uiHistory as never as { init(ctx: unknown): void }).init(context);
    (uidoc as never as { document: UIDocument }).document = interfaceDocument();
    (uidoc as never as { scheduleAutoSave: () => void }).scheduleAutoSave = () => undefined;
    (story as never as { index: unknown }).index = { schemaVersion: 1, stories: [], meta: {} };
    (story as never as { animationIndex: unknown }).animationIndex = { schemaVersion: 1, animations: [], meta: {} };

    const entry = story.createStory("Tale");
    const sceneId = story.getStoryDocument(entry.id).chapters[0].sceneIds[0];
    story.renameScene(entry.id, sceneId, "Opening");
    story.insertBlock(entry.id, sceneId, note("a", "first"), { parentId: null });

    const follow = new AgentFollowService();
    const writes: AgentWriteTarget[] = [];
    follow.onWrote(target => writes.push(target));
    const tool: AgentToolContext = {
        ctx: context,
        request: { callId: "call-1", tool: "test", args: {}, clientName: null, policy: { writesEnabled: true, allowedImportRoots: [] }, deadline: Date.now() + 60_000 },
        follow,
        offscreen: null as never,
        log: () => undefined,
    };
    const steps = (scopeId: string) => history.describe().find(stack => stack.scopeId === scopeId)?.undo ?? 0;
    const run = (handler: AgentToolHandler, args: Record<string, unknown>) => handler(args, tool);
    return { story, uidoc, history, local, context, graphDocument, follow, storyId: entry.id, sceneId, writes, steps, run };
}

function textOf(result: AgentCallResult): string {
    if (!result.ok) {
        throw new Error(`refused: ${result.error.code} ${result.error.message}`);
    }
    return result.content.map(item => (item.type === "text" ? item.text : "")).join("\n");
}

async function refusal(promise: Promise<AgentCallResult>): Promise<AgentRefusal> {
    try {
        await promise;
    } catch (error) {
        if (error instanceof AgentRefusal) {
            return error;
        }
        throw error;
    }
    throw new Error("expected a refusal");
}

/** The first text item of a show answer: the revision comment and the `.story` file. */
async function showScene(run: ReturnType<typeof createHarness>["run"], scene: string) {
    const result = await run(storyShow, { scene });
    if (!result.ok || result.content[0].type !== "text") {
        throw new Error("show failed");
    }
    return { text: result.content[0].text, revision: (result.structured as { revision: number }).revision };
}

/** The file with a narration line added straight after its header. */
function withNarration(text: string, line: string): string {
    const lines = text.split("\n");
    const at = lines.findIndex(item => item.startsWith("#scene"));
    lines.splice(at + 1, 0, line);
    return lines.join("\n");
}

beforeAll(async () => {
    await ensureWidgetModulesRegistered();
}, 120_000);

describe("story_apply", () => {
    it("writes the scene as one undo step on its own stack, and follow mode hears of it", async () => {
        const { story, history, storyId, sceneId, writes, steps, run } = createHarness();
        const shown = await showScene(run, "Opening");
        expect(shown.text.split("\n")[0]).toMatch(/^# revision \d+/);

        const result = await run(storyApply, { source: withNarration(shown.text, "The rain had not stopped."), baseRevision: shown.revision });
        expect(textOf(result)).toContain("Written.");
        const rows = Object.values(story.getStoryDocument(storyId).scenes[sceneId].blocks);
        expect(rows.length).toBe(2);
        expect(writes).toEqual([expect.objectContaining({ kind: "scene", storyId, sceneId })]);

        const scope = storySceneHistoryScope(storyId, sceneId);
        expect(steps(scope)).toBe(1);
        history.undo(scope);
        expect(Object.keys(story.getStoryDocument(storyId).scenes[sceneId].blocks)).toEqual(["a"]);
    }, 60_000);

    it("writes nothing on a dry run", async () => {
        const { story, storyId, sceneId, writes, steps, run } = createHarness();
        const shown = await showScene(run, "Opening");
        const before = JSON.stringify(story.getStoryDocument(storyId).scenes[sceneId]);
        const result = await run(storyApply, { source: withNarration(shown.text, "Only a rehearsal."), dryRun: true });
        expect(textOf(result)).toContain("Dry run: nothing written.");
        expect(result.ok && result.structured?.written).toBe(false);
        expect(JSON.stringify(story.getStoryDocument(storyId).scenes[sceneId])).toBe(before);
        expect(steps(storySceneHistoryScope(storyId, sceneId))).toBe(0);
        expect(writes).toEqual([]);
    }, 60_000);

    it("refuses a stale read and leaves the author's edit alone", async () => {
        const { story, storyId, sceneId, run } = createHarness();
        const shown = await showScene(run, "Opening");
        story.updateBlock(storyId, sceneId, "a", note("a", "typed by the author").payload);
        const refused = await refusal(run(storyApply, { source: withNarration(shown.text, "Too late."), baseRevision: shown.revision }));
        expect(refused.code).toBe("stale_revision");
        expect(Object.keys(story.getStoryDocument(storyId).scenes[sceneId].blocks)).toEqual(["a"]);
    }, 60_000);

    it("without a baseRevision, refuses rather than overwrite an edit the author made while it was checking", async () => {
        const { story, storyId, sceneId, steps, run } = createHarness();
        const shown = await showScene(run, "Opening");
        // The author types into the scene right after the call has read it, while the check runs.
        const read = story.getSceneContentRevision.bind(story);
        let typed = false;
        story.getSceneContentRevision = (storyRef: string, sceneRef: string) => {
            const revision = read(storyRef, sceneRef);
            if (!typed) {
                typed = true;
                queueMicrotask(() => story.updateBlock(storyId, sceneId, "a", note("a", "typed by the author").payload));
            }
            return revision;
        };
        const refused = await refusal(run(storyApply, { source: withNarration(shown.text, "Overwritten?") }));
        expect(refused.code).toBe("stale_revision");
        expect(refused.message).toContain("Nothing was written");
        const scene = story.getStoryDocument(storyId).scenes[sceneId];
        expect(Object.keys(scene.blocks)).toEqual(["a"]);
        expect((scene.blocks.a as StoryNoteBlock).payload.text.value).toBe("typed by the author");
        expect(steps(storySceneHistoryScope(storyId, sceneId))).toBe(0);
    }, 60_000);

    it("refuses a header naming a scene that does not exist, pointing at scene_create", async () => {
        const { run } = createHarness();
        const byId = await refusal(run(storyApply, { source: "#format 1\n#story Tale\n#scene Gone ⟦11111111-2222-4333-8444-555555555555⟧\nHello." }));
        expect(byId.code).toBe("not_found");
        expect(byId.hint).toContain("scene_create");
        const byName = await refusal(run(storyApply, { source: "#format 1\n#story Tale\n#scene Nowhere\nHello." }));
        expect(byName.code).toBe("not_found");
        expect(byName.hint).toContain("scene_create");
    });
});

describe("scene_create in a story it creates, and the chapter tools", () => {
    it("puts the scene where it was asked, with no default chapter or scene beside it", async () => {
        const { story, run } = createHarness();
        const result = await run(sceneCreate, { name: "Arrival", story: "Side", chapter: "Prologue" });
        expect(textOf(result)).toContain('Created story "Side" with scene "Arrival" in chapter "Prologue"');
        const created = story.listStories().find(entry => entry.name === "Side")!;
        const document = story.getStoryDocument(created.id);
        expect(document.chapters.map(chapter => chapter.name)).toEqual(["Prologue"]);
        expect(document.chapters[0].sceneIds.map(id => document.scenes[id].name)).toEqual(["Arrival"]);
        expect(Object.keys(document.scenes)).toHaveLength(1);
        expect(document.entrySceneId).toBe(document.chapters[0].sceneIds[0]);
    }, 60_000);

    it("makes the names it gave one step of undo, which leaves the story it made as it was made", async () => {
        const { story, history, steps, run } = createHarness();
        const fresh = story.getStoryDocument(story.createStory("Fresh").id);
        const madeWith = { chapter: fresh.chapters[0].name, scene: fresh.scenes[fresh.chapters[0].sceneIds[0]].name };
        const projectSteps = steps(projectHistoryScope());

        const result = await run(sceneCreate, { name: "Arrival", story: "Side", chapter: "Prologue" });
        expect(textOf(result)).toContain(`one step of undo in Studio gives back the names the new story made them with ("${madeWith.chapter}" and "${madeWith.scene}")`);
        expect(steps(projectHistoryScope())).toBe(projectSteps + 1);
        const storyId = story.listStories().find(entry => entry.name === "Side")!.id;
        const names = () => {
            const document = story.getStoryDocument(storyId);
            return { chapter: document.chapters[0].name, scene: document.scenes[document.chapters[0].sceneIds[0]].name };
        };

        expect(history.undo(projectHistoryScope())).toBe(true);
        expect(names()).toEqual(madeWith);
        expect(story.listStories().some(entry => entry.id === storyId)).toBe(true);
        expect(history.redo(projectHistoryScope())).toBe(true);
        expect(names()).toEqual({ chapter: "Prologue", scene: "Arrival" });
    }, 60_000);

    it("adds a scene to a story that exists as before, creating the chapter it names", async () => {
        const { story, storyId, run } = createHarness();
        await run(sceneCreate, { name: "Later", story: "Tale", chapter: "Two" });
        const document = story.getStoryDocument(storyId);
        expect(document.chapters.map(chapter => chapter.name)).toEqual(["Chapter 1", "Two"]);
    }, 60_000);

    it("renames a chapter as one undo step", async () => {
        const { story, storyId, history, run } = createHarness();
        await run(chapterRename, { chapter: "Chapter 1", name: "Act One" });
        expect(story.getStoryDocument(storyId).chapters[0].name).toBe("Act One");
        history.undo(projectHistoryScope());
        expect(story.getStoryDocument(storyId).chapters[0].name).toBe("Chapter 1");
    }, 60_000);

    it("deletes an empty chapter as one undo step, and refuses one that still holds scenes", async () => {
        const { story, storyId, history, run } = createHarness();
        const busy = await refusal(run(chapterDelete, { chapter: "Chapter 1" }));
        expect(busy.code).toBe("unavailable");
        expect(busy.message).toContain('"Opening"');

        const empty = story.createChapter(storyId, "Spare");
        await run(chapterDelete, { chapter: "Spare" });
        expect(story.getStoryDocument(storyId).chapters.map(chapter => chapter.id)).not.toContain(empty.id);
        history.undo(projectHistoryScope());
        expect(story.getStoryDocument(storyId).chapters.map(chapter => chapter.name)).toContain("Spare");

        const missing = await refusal(run(chapterDelete, { chapter: "Nowhere" }));
        expect(missing.code).toBe("not_found");
        expect(missing.hint).toContain('"Chapter 1"');
    }, 60_000);

    it("takes a chapter's rename or deletion back without taking back rows written since", async () => {
        const { story, storyId, sceneId, history, run } = createHarness();
        const rows = () => Object.keys(story.getStoryDocument(storyId).scenes[sceneId].blocks).sort();
        const chapters = () => story.getStoryDocument(storyId).chapters.map(chapter => chapter.name);
        await run(chapterRename, { chapter: "Chapter 1", name: "Act One" });
        story.insertBlock(storyId, sceneId, note("b", "written after the rename"), { parentId: null });
        expect(history.undo(projectHistoryScope())).toBe(true);
        expect(chapters()).toEqual(["Chapter 1"]);
        expect(rows()).toEqual(["a", "b"]);
        expect(history.redo(projectHistoryScope())).toBe(true);
        expect(chapters()).toEqual(["Act One"]);
        expect(rows()).toEqual(["a", "b"]);

        story.createChapter(storyId, "Spare");
        await run(chapterDelete, { chapter: "Spare" });
        story.insertBlock(storyId, sceneId, note("c", "written after the deletion"), { parentId: null });
        expect(history.undo(projectHistoryScope())).toBe(true);
        expect(chapters()).toEqual(["Act One", "Spare"]);
        expect(rows()).toEqual(["a", "b", "c"]);
        expect(history.redo(projectHistoryScope())).toBe(true);
        expect(chapters()).toEqual(["Act One"]);
        expect(rows()).toEqual(["a", "b", "c"]);
    }, 60_000);

    it("renames or deletes nothing when the author pauses while the story loads", async () => {
        const { story, storyId, follow, steps, run } = createHarness();
        story.createChapter(storyId, "Spare");
        // The bridge let each call in; the handler then awaits the story, and the author pauses.
        const renaming = run(chapterRename, { chapter: "Chapter 1", name: "Act One" });
        follow.setPaused(true);
        expect((await refusal(renaming)).code).toBe("paused");
        follow.setPaused(false);
        const deleting = run(chapterDelete, { chapter: "Spare" });
        follow.setPaused(true);
        const refused = await refusal(deleting);
        expect(refused.code).toBe("paused");
        expect(refused.message).toContain("Nothing was deleted.");
        expect(story.getStoryDocument(storyId).chapters.map(chapter => chapter.name)).toEqual(["Chapter 1", "Spare"]);
        expect(steps(projectHistoryScope())).toBe(0);
    }, 60_000);
});

describe("scene_create", () => {
    it("makes a scene in place as one undo step, and undo removes it rather than moving it", async () => {
        const { story, history, storyId, sceneId, steps, run } = createHarness();
        const ending = story.createScene(storyId, { name: "Ending" });
        const order = () => story.getStoryDocument(storyId).chapters[0].sceneIds;
        expect(order()).toEqual([sceneId, ending.id]);
        const projectSteps = steps(projectHistoryScope());

        const result = await run(sceneCreate, { name: "Middle", after: "Opening" });
        const middle = (result.ok ? result.structured?.scene : null) as { id: string };
        expect(order()).toEqual([sceneId, middle.id, ending.id]);
        expect(steps(projectHistoryScope())).toBe(projectSteps + 1);

        expect(history.undo(projectHistoryScope())).toBe(true);
        expect(order()).toEqual([sceneId, ending.id]);
        expect(story.getStoryDocument(storyId).scenes[middle.id]).toBeUndefined();
        expect(history.redo(projectHistoryScope())).toBe(true);
        expect(order()).toEqual([sceneId, middle.id, ending.id]);
        expect(story.getStoryDocument(storyId).scenes[middle.id]?.name).toBe("Middle");
    }, 60_000);

    it("takes back a chapter it made with the scene, and makes none when it refuses", async () => {
        const { story, history, storyId, steps, run } = createHarness();
        const chapters = () => story.getStoryDocument(storyId).chapters.map(chapter => chapter.name);
        const before = chapters();
        const refused = await refusal(run(sceneCreate, { name: "Lost", after: "Nowhere" }));
        expect(refused.code).toBe("not_found");
        expect(chapters()).toEqual(before);

        const projectSteps = steps(projectHistoryScope());
        await run(sceneCreate, { name: "Arrival", chapter: "Act 2" });
        expect(chapters()).toEqual([...before, "Act 2"]);
        expect(steps(projectHistoryScope())).toBe(projectSteps + 1);
        expect(history.undo(projectHistoryScope())).toBe(true);
        expect(chapters()).toEqual(before);
        expect(Object.values(story.getStoryDocument(storyId).scenes).some(scene => scene.name === "Arrival")).toBe(false);
    }, 60_000);
});

describe("scene_create across chapters", () => {
    it("opens a new chapter right after the `after` scene's chapter, as one undo step", async () => {
        const { story, history, storyId, sceneId, steps, run } = createHarness();
        const document = () => story.getStoryDocument(storyId);
        const first = document().chapters[0];
        const later = story.createChapter(storyId, "Act 3");
        story.createScene(storyId, { chapterId: later.id, name: "Finale" });
        const projectSteps = steps(projectHistoryScope());

        const result = await run(sceneCreate, { name: "Act 2 opens", chapter: "Act 2", after: "Opening" });
        const made = (result.ok ? result.structured?.scene : null) as { id: string };
        expect(document().chapters.map(chapter => chapter.name)).toEqual([first.name, "Act 2", "Act 3"]);
        expect(document().chapters[1].sceneIds).toEqual([made.id]);
        expect(document().chapters[0].sceneIds).toEqual([sceneId]);
        expect(steps(projectHistoryScope())).toBe(projectSteps + 1);

        expect(history.undo(projectHistoryScope())).toBe(true);
        expect(document().chapters.map(chapter => chapter.name)).toEqual([first.name, "Act 3"]);
        expect(history.redo(projectHistoryScope())).toBe(true);
        expect(document().chapters.map(chapter => chapter.name)).toEqual([first.name, "Act 2", "Act 3"]);
        expect(document().chapters[1].sceneIds).toEqual([made.id]);
    }, 60_000);

    it("puts the scene first in the existing next chapter, and refuses a chapter that does not follow", async () => {
        const { story, storyId, run } = createHarness();
        const document = () => story.getStoryDocument(storyId);
        const two = story.createChapter(storyId, "Act 2");
        const finale = story.createScene(storyId, { chapterId: two.id, name: "Duel" });
        story.createChapter(storyId, "Act 3");

        const result = await run(sceneCreate, { name: "Act 2 opens", chapter: "Act 2", after: "Opening" });
        const made = (result.ok ? result.structured?.scene : null) as { id: string };
        expect(document().chapters[1].sceneIds).toEqual([made.id, finale.id]);

        const refused = await refusal(run(sceneCreate, { name: "Lost", chapter: "Act 3", after: "Opening" }));
        expect(refused.code).toBe("invalid_args");
        expect(refused.message).toContain('chapter "Act 3" does not come right after it');
        expect(refused.hint).toContain("give a `chapter` name no chapter has yet");
        expect(Object.values(document().scenes).some(scene => scene.name === "Lost")).toBe(false);
    }, 60_000);
});

describe("ui_apply", () => {
    async function showPage(run: ReturnType<typeof createHarness>["run"]) {
        const result = await run(uiShow, { surface: "Title" });
        return { text: textOf(result), revision: (result.ok ? result.structured?.revision : null) as number };
    }

    it("replaces one page as one undo step on that page's stack", async () => {
        const { uidoc, history, steps, writes, run } = createHarness();
        const shown = await showPage(run);
        const projectSteps = steps(projectHistoryScope());
        expect(shown.text.split("\n")[0]).toBe(`# revision ${shown.revision} - pass it to ui_apply as baseRevision`);
        const edited = shown.text.replace("Hello", "Welcome back");
        expect(edited).not.toBe(shown.text);

        const result = await run(uiApply, { source: edited, baseRevision: shown.revision });
        expect(textOf(result)).toContain("Surfaces replaced: Title");
        expect(uidoc.getDocument().elements.title.props?.text).toBe("Welcome back");
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(1);
        expect(steps(projectHistoryScope())).toBe(projectSteps);
        expect(writes).toEqual([expect.objectContaining({ kind: "surface", surfaceId: "page" })]);

        history.undo(uiSurfaceHistoryScope("page"));
        expect(uidoc.getDocument().elements.title.props?.text).toBe("Hello");
    }, 60_000);

    it("writes nothing on a dry run, and refuses a stale read", async () => {
        const { uidoc, steps, run } = createHarness();
        const shown = await showPage(run);
        const edited = shown.text.replace("Hello", "Rehearsal");
        const dry = await run(uiApply, { source: edited, dryRun: true });
        expect(textOf(dry)).toContain("Dry run: nothing written.");
        expect(uidoc.getDocument().elements.title.props?.text).toBe("Hello");
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(0);

        uidoc.updateElementProps("title", { text: "By hand" });
        const refused = await refusal(run(uiApply, { source: edited, baseRevision: shown.revision }));
        expect(refused.code).toBe("stale_revision");
        expect(uidoc.getDocument().elements.title.props?.text).toBe("By hand");
    }, 60_000);

    /** The title page grown past one answer: a few hundred long texts. */
    function growTitlePage(uidoc: UIDocumentService) {
        const doc = uidoc.getDocument();
        for (let index = 0; index < 600; index += 1) {
            const id = `line${index}`;
            doc.elements[id] = element(id, "nl.text", "root", [], { y: index }, { text: `Line ${index} `.padEnd(160, "x") });
            doc.elements.root.childrenIds.push(id);
        }
    }

    async function showAllParts(run: ReturnType<typeof createHarness>["run"]) {
        const parts: string[] = [];
        let offset: number | null = 0;
        while (offset !== null) {
            const result = await run(uiShow, { surface: "Title", offset });
            parts.push(textOf(result));
            offset = (result.ok ? result.structured?.nextOffset : null) as number | null;
            expect(parts.length).toBeLessThan(20);
        }
        return parts;
    }

    it("serves a page too long for one answer in parts that join back into a page it applies", async () => {
        const { uidoc, run } = createHarness();
        growTitlePage(uidoc);
        const parts = await showAllParts(run);
        expect(parts.length).toBeGreaterThan(1);
        for (const part of parts) {
            expect(part.length).toBeLessThan(61_000);
        }
        expect(parts[0]).toMatch(/# ui_show part: characters 0-\d+ of \d+ at revision \d+ - call ui_show again with offset=\d+/);
        expect(parts[parts.length - 1]).toMatch(/the last part/);
        const joined = parts.join("").replace("Line 599 ", "Changed 599 ");
        const result = await run(uiApply, { source: joined });
        expect(textOf(result)).toContain("Surfaces replaced: Title");
        expect(String(uidoc.getDocument().elements.line599.props?.text)).toMatch(/^Changed 599/);
        expect(Object.keys(uidoc.getDocument().elements).filter(id => id.startsWith("line"))).toHaveLength(600);
    }, 60_000);

    it("prints the whole page uncut with `full`", async () => {
        const { uidoc, run } = createHarness();
        growTitlePage(uidoc);
        const result = await run(uiShow, { surface: "Title", full: true });
        expect(textOf(result)).not.toContain("# ui_show part:");
        expect(textOf(result).length).toBeGreaterThan(60_000);
        const refused = await refusal(run(uiShow, { surface: "Title", offset: 7 }));
        expect(refused.code).toBe("invalid_args");
    }, 60_000);

    it("refuses a source missing a part, or cut short the old way, before parsing or deleting anything", async () => {
        const { uidoc, run } = createHarness();
        growTitlePage(uidoc);
        const parts = await showAllParts(run);
        const before = JSON.stringify(uidoc.getDocument());
        const missing = await refusal(run(uiApply, { source: parts.slice(0, -1).join("") }));
        expect(missing.code).toBe("invalid_args");
        expect(missing.message).toMatch(/not the whole page: characters \d+-\d+ of \d+ are missing/);
        const oldCut = await refusal(run(uiApply, { source: `${parts[0]}\n... cut at 58801 of 99299 characters. This page is very large; edit it with ui_patch instead.` }));
        expect(oldCut.code).toBe("invalid_args");
        expect(oldCut.message).toMatch(/cut short at 58801 of 99299 characters/);
        expect(JSON.stringify(uidoc.getDocument())).toBe(before);
    }, 60_000);

    it("refuses a source with errors as check_failed, writing nothing", async () => {
        const { uidoc, run } = createHarness();
        const before = JSON.stringify(uidoc.getDocument());
        const refused = await refusal(run(uiApply, { source: "surface \"Title\" {\n  nl.nope \"x\"\n}\n" }));
        expect(refused.code).toBe("check_failed");
        expect(JSON.stringify(uidoc.getDocument())).toBe(before);
    }, 60_000);

    it("reports a team session's local refusal instead of an apply that never happened", async () => {
        const { uidoc, steps, writes, run } = createHarness({ team: { landed: true, refused: false } });
        const shown = await showPage(run);
        const before = JSON.stringify(uidoc.getDocument());
        // The sink an area-restricted or synchronizing session installs: the edit is consumed unsent.
        uidoc.setOperationSink({ handle: () => "refused" });

        const refused = await refusal(run(uiApply, { source: shown.text.replace("Hello", "Welcome back") }));
        expect(refused.code).toBe("unavailable");
        expect(refused.message).toMatch(/team session refused/i);
        expect(JSON.stringify(uidoc.getDocument())).toBe(before);
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(0);
        expect(writes).toEqual([]);
    }, 60_000);

    it("reports the team server's refusal instead of an apply that never landed", async () => {
        const { writes, run } = createHarness({ team: { landed: false, refused: true } });
        const shown = await showPage(run);

        const refused = await refusal(run(uiApply, { source: shown.text.replace("Hello", "Welcome back") }));
        expect(refused.code).toBe("unavailable");
        expect(refused.message).toMatch(/team server refused/i);
        expect(writes).toEqual([]);
    }, 60_000);
});

describe("blueprint writes", () => {
    const GREETER = (text: string) => `blueprint Greeter owner=globalMain id=bp-global
event Boot
    boot: blueprint.event.head.appBoot
    text: blueprint.data.stringLiteral value="${text}"
    log: blueprint.log

    boot -> log
    text -> log.value
`;

    it("records each blueprint on its own stack, which undoes exactly what it wrote", () => {
        const { context, graphDocument, history, steps } = createHarness();
        const owner = { kind: "surfaceMain" as const, surfaceId: "page" };
        graphDocument.blueprintDocument.blueprints.kept = createMainBlueprint({ id: "kept", name: "Kept", owner });
        graphDocument.blueprintDocument.ownerRecords[ownerRefToIndexKey(owner)] = { blueprintId: "kept" };
        const projectSteps = steps(projectHistoryScope());
        commitBlueprints(context, [{ id: "bp-global", name: "Global", owner: { kind: "globalMain" }, graphs: {} } as never]);
        expect(graphDocument.blueprintDocument.blueprints["bp-global"]?.name).toBe("Global");
        expect(graphDocument.blueprintDocument.ownerRecords.globalMain).toEqual({ blueprintId: "bp-global" });
        expect(steps(blueprintHistoryScope("bp-global"))).toBe(1);
        expect(steps(projectHistoryScope())).toBe(projectSteps);

        history.undo(blueprintHistoryScope("bp-global"));
        expect(graphDocument.blueprintDocument.blueprints["bp-global"]).toBeUndefined();
        expect(graphDocument.blueprintDocument.ownerRecords.globalMain).toBeUndefined();
        expect(graphDocument.blueprintDocument.blueprints.kept).toBeDefined();
        history.redo(blueprintHistoryScope("bp-global"));
        expect(graphDocument.blueprintDocument.ownerRecords.globalMain).toEqual({ blueprintId: "bp-global" });
    });

    it("lands on the stack the blueprint editor's Ctrl+Z reads, after the author's own edit, so one undo takes back only the agent's write", async () => {
        const { graphDocument, local, run } = createHarness();
        await run(blueprintApply, { source: GREETER("first") });
        local.clearBlueprintHistory("bp-global");
        // The author adds a layer in the blueprint editor: a step on the blueprint's own stack.
        local.ensureEventGraph("bp-global", "byHand", "Added by hand");
        expect(graphDocument.blueprintDocument.blueprints["bp-global"].graphs.eventIds).toContain("byHand");
        // The agent replaces the blueprint (a block replaces every graph of its owner).
        await run(blueprintApply, { source: GREETER("second") });
        expect(graphDocument.blueprintDocument.blueprints["bp-global"].graphs.eventIds).not.toContain("byHand");

        expect(local.undoBlueprint("bp-global")).toBe(true);
        expect(graphDocument.blueprintDocument.blueprints["bp-global"].graphs.eventIds).toContain("byHand");
        expect(local.undoBlueprint("bp-global")).toBe(true);
        expect(graphDocument.blueprintDocument.blueprints["bp-global"].graphs.eventIds).not.toContain("byHand");
    }, 60_000);

    it("shows a revision and refuses a write over a blueprint that changed since it was read", async () => {
        const { graphDocument, local, run, steps } = createHarness();
        await run(blueprintApply, { source: GREETER("first") });
        const shown = await run(blueprintShow, { blueprint: "bp-global" });
        const revision = (shown.ok ? shown.structured?.revision : null) as number;
        expect(typeof revision).toBe("number");
        expect(textOf(shown).split("\n")[0]).toBe(`# revision ${revision} - pass it to blueprint_apply as baseRevision`);

        // The shown text applies back as it is, carrying its revision.
        const applied = await run(blueprintApply, { source: textOf(shown), baseRevision: revision });
        expect(textOf(applied)).toContain("One step of undo in its blueprint editor.");

        const current = ((await run(blueprintShow, { blueprint: "bp-global" })) as { structured?: { revision: number } }).structured!.revision;
        local.ensureEventGraph("bp-global", "byHand", "Added by hand");
        const stepsBefore = steps(blueprintHistoryScope("bp-global"));
        const refused = await refusal(run(blueprintApply, { source: GREETER("too late"), baseRevision: current }));
        expect(refused.code).toBe("stale_revision");
        expect(refused.message).toContain("Nothing was written");
        expect(graphDocument.blueprintDocument.blueprints["bp-global"].graphs.eventIds).toContain("byHand");
        expect(steps(blueprintHistoryScope("bp-global"))).toBe(stepsBefore);
    }, 60_000);
});

describe("withCanonicalCommandVocabulary", () => {
    it("prints in the canonical tokens and puts the author's setting back, even on a throw", () => {
        const original = commandI18nStore.getPreference();
        try {
            commandI18nStore.setPreference(true);
            expect(withCanonicalCommandVocabulary(() => commandI18nStore.getPreference())).toBe(false);
            expect(commandI18nStore.getPreference()).toBe(true);
            expect(() => withCanonicalCommandVocabulary(() => {
                throw new Error("print failed");
            })).toThrow("print failed");
            expect(commandI18nStore.getPreference()).toBe(true);
            // Nested pins keep the outermost value.
            withCanonicalCommandVocabulary(() => withCanonicalCommandVocabulary(() => undefined));
            expect(commandI18nStore.getPreference()).toBe(true);
        } finally {
            commandI18nStore.setPreference(original);
        }
    });
});

describe("text-format helpers", () => {
    it("puts a .story report's errors first, whole entries at a time", () => {
        const report = ["warn   line:2  a warning", "       code.warn", "error  line:5  an error", "       code.error", "", "Not checked here: x."].join("\n");
        expect(diagnosticsForRefusal(report).split("\n").slice(0, 4)).toEqual([
            "error  line:5  an error",
            "       code.error",
            "warn   line:2  a warning",
            "       code.warn",
        ]);
    });
});

describe("forAgent", () => {
    it("points an agent at the lint tool, not at a command line it does not have", () => {
        expect(forAgent(formatCarriedFindings(1))).toContain("The `lint` tool lists it.");
        expect(forAgent(formatCarriedFindings(3))).toContain("The `lint` tool lists them.");
        const report = forAgent(formatDiagnostics([], { notRun: ["assets", "blueprint"] }));
        expect(report).toContain("Not checked by this write: assets, blueprint.");
        expect(report).toContain("the `lint` tool runs them");
        expect(report).not.toMatch(/--project|only a running Studio/);
    });
});

describe("blueprint_show by owner key", () => {
    it("matches the title page's widgets by the key as their ids read, separator and all", () => {
        // acceptance run #2: `widgetMain:narraleaf-studio:main-surface:<elementId>`, the form the tool
        // description recommended, answered not_found - the stored key escapes the surface id.
        const stored = ownerRefToIndexKey({ kind: "widgetMain", surfaceId: "narraleaf-studio:main-surface", elementId: "start-button" });
        expect(ownerQueryOf("widgetMain:narraleaf-studio:main-surface:start-button")).toBe(stored);
        expect(ownerQueryOf(stored)).toBe(stored);
        expect(ownerQueryOf("开始")).toBe("开始");
    });
});

describe("a widget's blueprint written with an id of its own", () => {
    /** The harness with Studio's lifecycle sweep on: every interface write gives a new widget its empty blueprint. */
    function harnessWithLifecycle() {
        ensureCoreBlueprintNodes();
        const harness = createHarness();
        const lifecycle = new UIBlueprintLifecycleCoordinator();
        lifecycle.setContext(harness.context);
        lifecycle.activate(harness.context);
        return harness;
    }

    const addButton = (id: string) => ({ surface: "Title", ops: [{ op: "add", parent: "root", type: "nl.button", id, name: id }] });

    const CLICKER = (id: string) => `blueprint Start owner=widgetMain surface=page element=start id=${id}
event Greet
    head: blueprint.fn.head
    text: blueprint.data.stringLiteral value="hi"
    log: blueprint.log

    head -> log
    text -> log.value
event Click
    click: blueprint.event.head.mouseClick
    call: blueprint.fn.call fnRef="fn:${id}:head"

    click -> call
`;

    it("replaces the empty blueprint ui_patch gave the button, under its id, and later ui_patch writes still go through", async () => {
        const { graphDocument, run } = harnessWithLifecycle();
        await run(uiPatch, addButton("start"));
        const key = widgetMainOwnerKey("page", "start");
        const given = graphDocument.blueprintDocument.ownerRecords[key]?.blueprintId;
        expect(given).toBeTruthy();

        const applied = await run(blueprintApply, { source: CLICKER("my-start") });
        expect(textOf(applied)).toContain(`already has an empty blueprint "${given}"`);
        const blueprints = graphDocument.blueprintDocument.blueprints;
        expect(Object.values(blueprints).filter(blueprint => ownerRefToIndexKey(blueprint.owner) === key).map(blueprint => blueprint.id)).toEqual([given]);
        expect(blueprints["my-start"]).toBeUndefined();
        expect(graphDocument.blueprintDocument.ownerRecords[key]).toEqual({ blueprintId: given });
        // The file's call to its own function under the id it wrote follows the blueprint to the id it kept.
        const refs = Object.values(blueprints[given!].graphs.events ?? {})
            .flatMap(layer => Object.values(layer.graph?.nodes ?? {}))
            .map(node => node.params?.fnRef)
            .filter(Boolean);
        expect(refs).toEqual([expect.stringMatching(new RegExp(`^fn:${given}:`))]);
        expect(() => assertValidBlueprintDocument(graphDocument.blueprintDocument)).not.toThrow();

        const patched = await run(uiPatch, addButton("quit"));
        expect(textOf(patched)).toContain("Applied 1 operation(s)");
        expect(graphDocument.blueprintDocument.ownerRecords[widgetMainOwnerKey("page", "quit")]).toBeDefined();
    }, 60_000);

    it("refuses an id of its own over a widget blueprint that already holds graphs, writing nothing", async () => {
        const { graphDocument, run } = harnessWithLifecycle();
        await run(uiPatch, addButton("start"));
        const key = widgetMainOwnerKey("page", "start");
        await run(blueprintApply, { source: CLICKER("my-start") });
        const before = JSON.stringify(graphDocument.blueprintDocument);
        const refused = await refusal(run(blueprintApply, { source: CLICKER("another-id") }));
        expect(refused.code).toBe("check_failed");
        expect(refused.message).toContain("compile.owner_has_blueprint");
        expect(refused.message).toContain(`id=${graphDocument.blueprintDocument.ownerRecords[key].blueprintId}`);
        expect(JSON.stringify(graphDocument.blueprintDocument)).toBe(before);
    }, 60_000);

    it("refuses an id that is another owner's blueprint", async () => {
        const { graphDocument, run } = harnessWithLifecycle();
        await run(uiPatch, addButton("start"));
        await run(uiPatch, addButton("quit"));
        const quitId = graphDocument.blueprintDocument.ownerRecords[widgetMainOwnerKey("page", "quit")].blueprintId;
        const refused = await refusal(run(blueprintApply, { source: CLICKER(quitId) }));
        expect(refused.code).toBe("check_failed");
        expect(refused.message).toContain("compile.id_of_another_owner");
    }, 60_000);

    it("drops an empty blueprint a project was left with beside its widget's own, so ui_patch writes again", async () => {
        const { graphDocument, run } = harnessWithLifecycle();
        await run(uiPatch, addButton("start"));
        const key = widgetMainOwnerKey("page", "start");
        const given = graphDocument.blueprintDocument.ownerRecords[key].blueprintId;
        // The state an earlier Studio left: a second blueprint on the owner, the record moved to it.
        graphDocument.blueprintDocument.blueprints["my-start"] = { ...JSON.parse(JSON.stringify(graphDocument.blueprintDocument.blueprints[given])), id: "my-start" };
        graphDocument.blueprintDocument.ownerRecords[key] = { blueprintId: "my-start" };

        const patched = await run(uiPatch, addButton("quit"));
        expect(textOf(patched)).toContain("Applied 1 operation(s)");
        expect(graphDocument.blueprintDocument.blueprints[given]).toBeUndefined();
        expect(() => assertValidBlueprintDocument(graphDocument.blueprintDocument)).not.toThrow();
    }, 60_000);

    it("names the blueprint to remove when the one left beside its widget's own holds graphs", () => {
        const owner = { kind: "widgetMain" as const, surfaceId: "page", elementId: "start" };
        const key = ownerRefToIndexKey(owner);
        const document = emptyBlueprints();
        document.blueprints.kept = createMainBlueprint({ id: "kept", name: "Start", owner });
        document.blueprints.orphan = { ...createMainBlueprint({ id: "orphan", name: "Old start", owner }), graphs: { eventIds: ["e"], events: { e: { id: "e", name: "Click", graph: { nodes: {} } } }, functionIds: [], functions: {} } };
        document.ownerRecords[key] = { blueprintId: "kept" };
        let caught: unknown = null;
        try {
            assertValidBlueprintDocument(document);
        } catch (error) {
            caught = error;
        }
        expect(caught).toBeInstanceOf(BlueprintDocumentValidationError);
        expect((caught as BlueprintDocumentValidationError).message).toContain(`"orphan" ("Old start")`);
        expect((caught as BlueprintDocumentValidationError).hint).toContain("blueprint_remove");
    });
});
