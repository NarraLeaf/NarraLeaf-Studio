// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LiveStoryOp } from "@shared/live/ops";
import type { StoryDocument, StoryNoteBlock } from "@shared/types/story";
import { applyProjectOp, projectDocumentPath } from "@shared/authority/project";
import { createEmptyStoryDocument, createEmptyStoryLibraryIndex, createStoryLibraryEntry } from "@shared/story/storyModel";
import { Services } from "@/lib/workspace/services/services";
import { SaveStatusService } from "@/lib/workspace/services/autosave/SaveStatusService";
import { flushPendingSaves } from "@/lib/workspace/services/autosave/flushPendingSaves";
import { StoryService } from "@/lib/workspace/services/story/StoryService";
import { HistoryService } from "@/lib/workspace/services/history/HistoryService";
import { StorySceneEditorTab } from "../scene-editor/StorySceneEditorTab";
import { EMPTY_STORY_COMMAND_CONTEXT } from "../scene-editor/storyCommandValues";

// The actual tab, printer, reconciler and service run together. Monaco supplies only its buffer
// and events, so a click can be delivered without first manufacturing a blur.
let text: string;
let change: () => void;
let focus: () => void;
let blur: () => void;
const dispose = vi.fn();
vi.mock("./narralangMonaco", () => ({
    defineStudioMonacoTheme: vi.fn(), watchStudioMonacoTheme: () => vi.fn(), installNarralangLanguage: vi.fn(),
    WORKER_FREE_EDITOR_OPTIONS: {}, STUDIO_MONACO_THEME: "test",
    monaco: {
        MarkerSeverity: { Error: 1 },
        editor: {
            setModelMarkers: vi.fn(),
            createModel: (value: string) => {
                text = value;
                return {
                    getValue: () => text,
                    setValue: (next: string) => { text = next; change(); },
                    getLineCount: () => text.split("\n").length,
                    getLineMaxColumn: () => 12,
                    dispose: vi.fn(),
                };
            },
            create(_: unknown, options: { model: { getValue(): string } }) {
                const model = options.model;
                text = model.getValue();
                return {
                    getModel: () => model, updateOptions: vi.fn(), saveViewState: () => null, dispose,
                    onDidChangeModelContent(fn: () => void) { change = fn; return { dispose: vi.fn() }; },
                    onDidFocusEditorText(fn: () => void) { focus = fn; return { dispose: vi.fn() }; },
                    onDidBlurEditorText(fn: () => void) { blur = fn; return { dispose: vi.fn() }; },
                };
            },
        },
    },
}));
vi.mock("../scene-editor/StoryRefNavigationProvider", () => ({ StoryRefNavigationProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/lib/settings/useGlobalSettings", () => ({ useGlobalSettings: () => ({ values: {}, loading: false }) }));
vi.mock("@/apps/workspace/hooks/keybinding/useKeybinding", async original => ({ ...await original<object>(), useKeybindings: vi.fn() }));
vi.mock("./narralangUi", () => ({ narralangUiEnabled: () => true }));
vi.mock("@/lib/workspace/hooks/useAssetLibraryRevision", () => ({ useAssetLibraryRevision: () => 0 }));
vi.mock("@/lib/workspace/hooks/useAssetObjectUrl", () => ({ useAssetObjectUrl: () => ({ url: null }) }));
vi.mock("../../assets/editors/text/useTextEditorViewOptions", () => ({ useTextEditorViewOptions: () => ({}) }));
vi.mock("../../assets/state/useAssetSetPickerSource", () => ({ useAssetSetPickerSource: () => ({}) }));
vi.mock("../../assets/components/AssetSelector", () => ({ AssetSelector: () => null }));
vi.mock("../../agent/AgentEditorLockCapsule", () => ({ AgentEditorLockCapsule: () => null }));
vi.mock("../../scene-history/StoryRowHistoryModal", () => ({ StoryRowHistoryModal: () => null }));
vi.mock("../scene-editor/preview/storyPreviewHub", () => ({ getStoryPreviewHub: () => null, useStoryPreviewLayout: () => null }));
vi.mock("../scene-editor/preview/useStoryScenePreviewController", () => ({ useStoryScenePreviewController: () => ({}) }));
vi.mock("../scene-editor/StoryCommandLineView", () => ({
    StoryCommandLineProvider: ({ children }: { children: unknown }) => children, StoryCommandLineReader: () => null,
}));
vi.mock("@/lib/i18n", async original => ({
    ...await original<typeof import("@/lib/i18n")>(),
    useTranslation: () => ({ t: (key: string) => key, tn: (key: string) => key }),
}));
vi.mock("../../../context", () => ({ useWorkspace: () => ({ context, isInitialized: true }), useOptionalWorkspace: () => null }));
vi.mock("@/apps/workspace/components/ui/ShortcutContextMenu", () => ({ ShortcutContextMenu: () => null }));
vi.mock("@/apps/workspace/hooks/useWorkspaceFrozen", () => ({ useWorkspaceFreeze: () => null }));
vi.mock("../../refactor/useStoryRowRefactorMenu", () => ({ useStoryRowRefactorMenu: () => () => [] }));
vi.mock("../scene-editor/useStorySceneEditorController", () => ({
    useStorySceneEditorController: () => ({
        context, selectionRootIds: () => [], unresolvedSpeakerRowIds: () => [], subscribeRowReveal: () => vi.fn(), density: "compact", tempSpeakers: [], isInitialized: true, document: story, scene: story.scenes[sceneId],
        rootRef: { current: null }, scrollContainerRef: { current: null }, visibleRows: [],
        selectedBlockIds: new Set(), editorMode: { kind: "idle" }, characters: [],
        rowFilter: { facets: new Set(), speakers: new Set() }, commandContext: EMPTY_STORY_COMMAND_CONTEXT,
    }),
}));

let story: StoryDocument;
let sceneId: string;
let service: StoryService;
let history: HistoryService;
let saveStatus: SaveStatusService;
let pending: boolean;
const ops: LiveStoryOp[] = [];
const context = {
    project: { resolve: () => null },
    services: {
        get(id: Services) {
            switch (id) {
                case Services.Story: return service;
                case Services.History: return history;
                case Services.LocalBlueprint: return { listSavedVariables: () => [], listPersistentVariables: () => [] };
                case Services.SaveStatus: return saveStatus;
                case Services.Assets: return { flushOwedWrites: async () => undefined };
                case Services.Character: return { listCharacter: () => [], flushPendingChanges: async () => undefined };
                case Services.Console: return { registerChannel: () => undefined };
                default: return null;
            }
        },
    },
};
function note(id: string, value: string): StoryNoteBlock {
    return { id, kind: "note", parentId: null, childrenIds: [], payload: { text: { textId: `id-${id}`, role: "note", value } } };
}
function update(blockId: string, value: string): LiveStoryOp {
    return { op: "update-block", sceneId, blockId, payload: note(blockId, value).payload };
}
function edit(value: string) {
    act(() => { text = value; change(); });
}
function close() {
    fireEvent.click(screen.getByLabelText("story.narralang.view.close"));
}
function confirm() {
    ops.forEach((op, index) => service.applyLiveOp(story.id, op, pending ? `op-${index + 1}` : undefined));
}

beforeEach(async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    vi.clearAllMocks();
    text = "";
    ops.length = 0;
    pending = true;
    story = createEmptyStoryDocument({ id: crypto.randomUUID(), name: "Story", now: new Date().toISOString(), generateId: () => crypto.randomUUID() });
    sceneId = story.chapters[0].sceneIds[0];
    const scene = story.scenes[sceneId];
    scene.rootBlockIds = ["a", "b"];
    scene.blocks = { a: note("a", "alpha"), b: note("b", "bravo") };
    service = new StoryService();
    saveStatus = new SaveStatusService();
    history = new HistoryService();
    history.setContext(context as never);
    service.setContext(context as never);
    service["documents"].set(story.id, story);
    vi.spyOn(service["autoSaver"], "schedule").mockImplementation(() => undefined);
    service.setOperationSink({
        handle(_, op, _derived, sent) {
            ops.push(op);
            if (pending) sent?.(`op-${ops.length}`);
            return true;
        },
    });
    render(<StorySceneEditorTab tabId="test" payload={{ storyId: story.id, sceneId }} active={false} />);
    fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
    await waitFor(() => expect(text).toContain("alpha"));
    act(focus);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("closing the scene script", () => {
    it("reports a refused script, then sends the corrected draft on a workspace flush without blur", async () => {
        const original = text;
        edit(original + "\n  wait 一会儿");
        await act(async () => {
            expect((await flushPendingSaves(context as never)).flushed).toBe(false);
        });
        expect(ops).toEqual([]);
        expect(text).toContain("wait 一会儿");
        edit(original.replace("alpha", "mine"));
        await act(async () => {
            expect((await flushPendingSaves(context as never)).flushed).toBe(true);
        });
        expect(ops).toEqual([update("a", "mine")]);
        close();
        expect(ops).toHaveLength(1);
    });

    it("sends the focused draft exactly once before closing without blur", () => {
        edit(text.replace("alpha", "mine"));
        close();
        expect(ops).toEqual([update("a", "mine")]);
        expect(dispose).toHaveBeenCalledOnce();
        confirm();
        expect(story.scenes[sceneId].blocks.a.payload).toEqual(note("a", "mine").payload);
    });

    it("keeps a refused draft editable until corrected", () => {
        const original = text;
        const invalid = original + "\n  wait 一会儿";
        edit(invalid);
        close();
        expect(dispose).not.toHaveBeenCalled();
        expect(text).toBe(invalid);
        expect(screen.getByText("story.narralang.view.unread")).toBeTruthy();
        expect(ops).toEqual([]);
        edit(original.replace("alpha", "fixed"));
        close();
        expect(ops).toEqual([update("a", "fixed")]);
        expect(dispose).toHaveBeenCalledOnce();
    });

    it("retains the draft on an unavailable write and retries once", () => {
        const commit = vi.spyOn(service, "commitSceneReplacement").mockReturnValueOnce(false);
        edit(text.replace("alpha", "mine"));
        close();
        expect(dispose).not.toHaveBeenCalled();
        expect(screen.getByRole("alert").textContent).toContain("workspace.shell.statusBar.saveFailed");
        expect(text).toContain("mine");
        expect(ops).toEqual([]);
        close();
        expect(ops).toEqual([update("a", "mine")]);
        expect(commit).toHaveBeenCalledTimes(2);
        expect(dispose).toHaveBeenCalledOnce();
    });

    it("keeps the draft when dispatch throws and sends the corrected text once", () => {
        vi.spyOn(service, "commitSceneReplacement").mockImplementationOnce(() => { throw new Error("offline"); });
        edit(text.replace("alpha", "mine"));
        close();
        expect(screen.getByRole("alert").textContent).toContain("workspace.shell.statusBar.saveFailed");
        expect(dispose).not.toHaveBeenCalled();
        expect(ops).toEqual([]);
        edit(text.replace("mine", "corrected"));
        close();
        expect(ops).toEqual([update("a", "corrected")]);
        expect(dispose).toHaveBeenCalledOnce();
    });

    it("does not resubmit a successful blur on close", () => {
        const commit = vi.spyOn(service, "commitSceneReplacement");
        edit(text.replace("alpha", "mine"));
        act(blur);
        close();
        expect(commit).toHaveBeenCalledOnce();
        expect(ops).toEqual([update("a", "mine")]);
    });

    it("does not resubmit a successful idle commit on blur or close", async () => {
        const commit = vi.spyOn(service, "commitSceneReplacement");
        edit(text.replace("alpha", "idle"));
        await waitFor(() => expect(ops).toEqual([update("a", "idle")]));
        act(blur);
        close();
        expect(commit).toHaveBeenCalledOnce();
        expect(ops).toEqual([update("a", "idle")]);
    });

    it("closes a clean view without writing", () => {
        close();
        expect(dispose).toHaveBeenCalledOnce();
        expect(ops).toEqual([]);
    });
});

describe("committing a scene edited concurrently", () => {
    it("sends only A when B changes in place before the first blur", () => {
        edit(text.replace("alpha", "mine"));
        service.applyLiveOp(story.id, update("b", "theirs"));
        act(blur);
        expect(ops).toEqual([update("a", "mine")]);
        confirm();
        expect(story.scenes[sceneId].blocks.a.payload).toEqual(note("a", "mine").payload);
        expect(story.scenes[sceneId].blocks.b.payload).toEqual(note("b", "theirs").payload);
    });

    it("preserves remote B in the local document without an operation sink", () => {
        service.setOperationSink(null);
        edit(text.replace("alpha", "mine"));
        service.applyLiveOp(story.id, update("b", "theirs"));
        act(blur);
        expect(ops).toEqual([]);
        expect(story.scenes[sceneId].blocks.a.payload).toEqual(note("a", "mine").payload);
        expect(story.scenes[sceneId].blocks.b.payload).toEqual(note("b", "theirs").payload);
    });

    it("sends only the next change after an echo and an unrelated remote edit", () => {
        edit(text.replace("alpha", "first"));
        act(blur);
        confirm();
        service.applyLiveOp(story.id, update("b", "theirs"));
        act(focus);
        edit(text.replace("first", "second"));
        act(blur);
        expect(ops).toEqual([update("a", "first"), update("a", "second")]);
        service.applyLiveOp(story.id, ops[1], "op-2");
        expect(story.scenes[sceneId].blocks.b.payload).toEqual(note("b", "theirs").payload);
    });

    it("blocks conflicting writes, retains the draft and retries against the original base", () => {
        edit(text.replace("alpha", "mine"));
        service.applyLiveOp(story.id, update("a", "theirs"));
        act(blur);
        expect(ops).toEqual([]);
        close();
        expect(screen.getByRole("alert").textContent).toContain("story.structuralOps.moveRows.refused");
        expect(text).toContain("mine");
        expect(dispose).not.toHaveBeenCalled();
        service.applyLiveOp(story.id, update("a", "alpha"));
        close();
        expect(ops).toEqual([update("a", "mine")]);
    });

    it("refuses a remote deletion of a locally edited row", () => {
        edit(text.replace("alpha", "mine"));
        service.applyLiveOp(story.id, { op: "delete-block", sceneId, blockId: "a" });
        act(blur);
        expect(ops).toEqual([]);
        expect(text).toContain("mine");
        expect(screen.getByRole("alert").textContent).toContain("story.structuralOps.moveRows.refused");
    });

    it("accepts an identical remote edit without resending it", () => {
        edit(text.replace("alpha", "mine"));
        service.applyLiveOp(story.id, update("a", "mine"));
        close();
        expect(ops).toEqual([]);
        expect(dispose).toHaveBeenCalledOnce();
    });

    it.each([false, true])("checks a remote change hidden by an optimistic update (identical remote edit first = %s)", identical => {
        edit(text.replace("alpha", "first"));
        act(blur);
        if (identical) service.applyLiveOp(story.id, update("a", "first"), "other-client");
        service.applyLiveOp(story.id, update("a", "theirs"));
        act(focus);
        edit(text.replace("first", "second"));
        act(blur);
        expect(ops).toEqual([update("a", "first")]);
        expect(screen.getByRole("alert").textContent).toContain("story.structuralOps.moveRows.refused");
        expect(text).toContain("second");
        service.applyLiveOp(story.id, ops[0], "op-1");
        close();
        expect(ops).toEqual([update("a", "first"), update("a", "second")]);
    });

    it("reopens on a delayed send with the remote row included", async () => {
        pending = false;
        edit(text.replace("alpha", "first"));
        act(blur);
        close();
        service.applyLiveOp(story.id, update("b", "theirs"));
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(text).toContain("theirs"));
        expect(text).toContain("first");
        act(focus);
        edit(text.replace("first", "second"));
        act(blur);
        expect(ops).toEqual([update("a", "first"), update("a", "second")]);
        confirm();
        expect(story.scenes[sceneId].blocks.b.payload).toEqual(note("b", "theirs").payload);
    });

    it("keeps editing while the first of two delayed sends has arrived", () => {
        pending = false;
        edit(text.replace("alpha", "first"));
        act(blur);
        act(focus);
        edit(text.replace("first", "second"));
        act(blur);
        service.applyLiveOp(story.id, ops[0]);
        act(focus);
        edit(text.replace("second", "third"));
        act(blur);
        expect(ops).toEqual([update("a", "first"), update("a", "second"), update("a", "third")]);
    });

    it.each([true, false])("keeps remote B across successive sends (draw pending = %s)", draw => {
        pending = draw;
        edit(text.replace("alpha", "first"));
        act(blur);
        service.applyLiveOp(story.id, update("b", "theirs"));
        act(focus);
        edit(text.replace("first", "second"));
        act(blur);
        expect(ops).toEqual([update("a", "first"), update("a", "second")]);
        confirm();
        expect(story.scenes[sceneId].blocks.a.payload).toEqual(note("a", "second").payload);
        expect(story.scenes[sceneId].blocks.b.payload).toEqual(note("b", "theirs").payload);
    });

    it.each([false, true])("keeps a team refusal dirty until the sink can send (blur = %s)", blurFirst => {
        let allowed = false;
        service.setOperationSink({
            library: () => true,
            handle(_, op, _derived, sent) {
                if (allowed) {
                    ops.push(op);
                    sent?.(`op-${ops.length}`);
                }
                return true;
            },
        });
        const draft = text.replace("alpha", "mine");
        edit(draft);
        if (blurFirst) act(blur);
        close();
        expect(ops).toEqual([]);
        expect(dispose).not.toHaveBeenCalled();
        expect(text).toBe(draft);
        expect(screen.getByRole("alert").textContent).toContain("saveFailed");
        expect(service.pendingScriptEdit(story.id, sceneId)).toBeNull();
        service.applyLiveOp(story.id, update("b", "theirs"));
        allowed = true;
        close();
        expect(dispose).toHaveBeenCalledOnce();
        expect(ops).toEqual([update("a", "mine")]);
        confirm();
        expect(story.scenes[sceneId].blocks.b.payload).toEqual(note("b", "theirs").payload);
    });

    it("restores the submitted text after rejection and retries against its original print", async () => {
        const draft = text.replace("alpha", "mine").trimEnd();
        edit(draft);
        service.applyLiveOp(story.id, update("b", "theirs"));
        act(blur);
        close();
        expect(dispose).toHaveBeenCalledOnce();
        expect(service.abandonPending(story.id, "op-1")).toBe(true);
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(text).toBe(draft));
        expect(screen.getByRole("alert").textContent).toContain("saveFailed");
        close();
        expect(ops).toEqual([update("a", "mine"), update("a", "mine")]);
        service.applyLiveOp(story.id, ops[1], "op-2");
        expect(story.scenes[sceneId].blocks.b.payload).toEqual(note("b", "theirs").payload);
        expect(service.scriptDraft(story.id, sceneId)).toBeUndefined();
    });

    it("keeps newer typing across a refusal and detects a conflicting remote change", () => {
        edit(text.replace("alpha", "first"));
        act(blur);
        act(focus);
        const draft = text.replace("first", "second");
        edit(draft);
        act(() => { service.abandonPending(story.id, "op-1"); });
        service.applyLiveOp(story.id, update("a", "theirs"));
        close();
        expect(text).toBe(draft);
        expect(dispose).not.toHaveBeenCalled();
        expect(ops).toEqual([update("a", "first")]);
        expect(screen.getByRole("alert").textContent).toContain("story.structuralOps.moveRows.refused");
    });

    it.each([true, false])("retains the latest rejected edit after an earlier receipt (accepted = %s)", async accepted => {
        edit(text.replace("alpha", "first"));
        act(blur);
        act(focus);
        const draft = text.replace("first", "second");
        edit(draft);
        close();
        if (accepted) service.applyLiveOp(story.id, ops[0], "op-1");
        else service.abandonPending(story.id, "op-1");
        service.abandonPending(story.id, "op-2");
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(text).toBe(draft));
        close();
        expect(ops).toEqual([update("a", "first"), update("a", "second"), update("a", "second")]);
        service.applyLiveOp(story.id, ops[2], "op-3");
        expect(story.scenes[sceneId].blocks.a.payload).toEqual(note("a", "second").payload);
    });

    it.each([false, true])("retries only the outstanding edit after withdrawing a rejected row (blur = %s)", async blurFirst => {
        const submitted = text.replace("alpha", "withdrawn").replace("bravo", "keep");
        edit(submitted);
        act(blur);
        close();
        expect(ops).toEqual([update("a", "withdrawn"), update("b", "keep")]);
        expect(service.abandonPending(story.id, "op-1")).toBe(true);
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("saveFailed"));
        expect(text).toBe(submitted);
        act(focus);
        const revised = submitted.replace("withdrawn", "alpha").trimEnd();
        edit(revised);
        if (blurFirst) act(blur);
        close();
        expect(dispose).toHaveBeenCalledTimes(2);
        expect(ops).toHaveLength(2);

        expect(service.abandonPending(story.id, "op-2")).toBe(true);
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("saveFailed"));
        expect(text).toBe(revised);
        close();
        expect(ops.slice(2)).toEqual([update("b", "keep")]);
        service.applyLiveOp(story.id, ops[2], "op-3");
        expect(story.scenes[sceneId].blocks.a.payload).toEqual(note("a", "alpha").payload);
        expect(story.scenes[sceneId].blocks.b.payload).toEqual(note("b", "keep").payload);
        expect(service.scriptDraft(story.id, sceneId)).toBeUndefined();
    });

    it.each([true, false])("settles a withdrawn pending edit against its receipt (accepted = %s)", async accepted => {
        const original = text;
        const submitted = text.replace("alpha", "first").replace("bravo", "second");
        edit(submitted);
        close();
        expect(ops).toEqual([update("a", "first"), update("b", "second")]);
        service.abandonPending(story.id, "op-1");
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(text).toBe(submitted));
        act(focus);
        edit(original);
        close();
        expect(ops).toHaveLength(2);
        expect(service.scriptDraft(story.id, sceneId)?.text).toBe(original);
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(text).toBe(original));
        close();
        if (accepted) {
            service.applyLiveOp(story.id, ops[1], "op-2");
            await waitFor(() => expect(ops.slice(2)).toEqual([update("b", "bravo")]));
            expect(service.getConfirmedStoryDocument(story.id).scenes[sceneId].blocks.b.payload).toEqual(note("b", "second").payload);
            service.applyLiveOp(story.id, ops[2], "op-3");
        } else {
            service.abandonPending(story.id, "op-2");
            expect(ops).toHaveLength(2);
        }
        await waitFor(() => expect(service.scriptDraft(story.id, sceneId)).toBeUndefined());
        expect(ops).toHaveLength(accepted ? 3 : 2);
        expect(story.scenes[sceneId].blocks.b.payload).toEqual(note("b", "bravo").payload);
    });

    it.each([true, false])("preserves a focused edit while settling a withdrawn change on another row (accepted = %s)", async accepted => {
        close();
        service.applyLiveOp(story.id, { op: "insert-block", sceneId, block: note("c", "charlie"), target: { parentId: null } });
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(text).toContain("charlie"));
        act(focus);
        const original = text;
        const submitted = original.replace("alpha", "first").replace("charlie", "third");
        edit(submitted);
        close();
        expect(ops).toEqual([update("a", "first"), update("c", "third")]);
        expect(service.abandonPending(story.id, "op-1")).toBe(true);
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(text).toBe(submitted));
        act(focus);
        edit(original);
        close();
        expect(ops).toHaveLength(2);
        expect(service.scriptDraft(story.id, sceneId)?.text).toBe(original);

        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(text).toBe(original));
        act(focus);
        const revised = original.replace("bravo", "B2");
        edit(revised);
        act(() => {
            if (accepted) service.applyLiveOp(story.id, ops[1], "op-2");
            else expect(service.abandonPending(story.id, "op-2")).toBe(true);
        });
        const compensation = accepted ? [update("c", "charlie")] : [];
        await waitFor(() => expect(ops.slice(2)).toEqual(compensation));
        expect(text).toBe(revised);
        expect(service.getConfirmedStoryDocument(story.id).scenes[sceneId].blocks.c.payload).toEqual(note("c", accepted ? "third" : "charlie").payload);
        close();
        expect(ops.slice(2)).toEqual([...compensation, update("b", "B2")]);
        ops.slice(2).forEach((op, index) => service.applyLiveOp(story.id, op, `op-${index + 3}`));
        await waitFor(() => expect(service.scriptDraft(story.id, sceneId)).toBeUndefined());
        expect(service.hasPendingEdits(story.id)).toBe(false);
        for (const doc of [story, service.getConfirmedStoryDocument(story.id)]) {
            const blocks = doc.scenes[sceneId].blocks;
            expect(blocks.a.payload).toEqual(note("a", "alpha").payload);
            expect(blocks.b.payload).toEqual(note("b", "B2").payload);
            expect(blocks.c.payload).toEqual(note("c", "charlie").payload);
        }
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(text).toBe(revised));
        close();
        expect(ops).toHaveLength(accepted ? 4 : 3);
    });

    it.each([true, false])("keeps a new edit over a pending row after partial refusal (accepted = %s)", async accepted => {
        const revised = text.replace("bravo", "third");
        const submitted = text.replace("alpha", "first").replace("bravo", "second");
        edit(submitted);
        close();
        service.abandonPending(story.id, "op-1");
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(text).toBe(submitted));
        act(focus);
        edit(revised);
        close();
        expect(ops).toEqual([update("a", "first"), update("b", "second"), update("b", "third")]);
        if (accepted) service.applyLiveOp(story.id, ops[1], "op-2");
        else service.abandonPending(story.id, "op-2");
        expect(service.scriptDraft(story.id, sceneId)?.text).toBe(revised);
        service.applyLiveOp(story.id, ops[2], "op-3");
        expect(story.scenes[sceneId].blocks.b.payload).toEqual(note("b", "third").payload);
        expect(service.scriptDraft(story.id, sceneId)).toBeUndefined();
    });

    it("retries only the rejected row after partial confirmation", async () => {
        const draft = text.replace("alpha", "first").replace("bravo", "second");
        edit(draft);
        close();
        service.abandonPending(story.id, "op-1");
        service.applyLiveOp(story.id, ops[1], "op-2");
        service.applyLiveOp(story.id, update("b", "theirs"));
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(text).toBe(draft));
        close();
        expect(ops).toEqual([update("a", "first"), update("b", "second"), update("a", "first")]);
        service.applyLiveOp(story.id, ops[2], "op-3");
        expect(story.scenes[sceneId].blocks.b.payload).toEqual(note("b", "theirs").payload);
    });

    it.each([true, false])("keeps the second receipt live across reopening after an older refusal (accepted = %s)", async accepted => {
        edit(text.replace("alpha", "first"));
        act(blur);
        act(focus);
        const draft = text.replace("first", "second");
        edit(draft);
        close();
        service.abandonPending(story.id, "op-1");
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("saveFailed"));
        close();
        expect(ops).toHaveLength(2);
        if (accepted) {
            service.applyLiveOp(story.id, ops[1], "op-2");
            expect(service.scriptDraft(story.id, sceneId)).toBeUndefined();
        } else {
            service.abandonPending(story.id, "op-2");
            fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
            await waitFor(() => expect(text).toBe(draft));
            close();
            expect(ops[2]).toEqual(update("a", "second"));
        }
    });
});

describe("script receipts across team document restoration", () => {
    async function reopen() {
        text = "";
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(text).toContain("bravo"));
        act(focus);
    }

    function restore() {
        const snapshot = service.snapshotLoadedDocuments();
        act(() => service.restoreTeamDocuments(snapshot));
        story = service.getStoryDocument(story.id);
        expect(service.hasPendingEdits(story.id)).toBe(false);
    }

    it.each(["before", "during", "success"])("settles a new withdrawal independently of an old reply (%s)", async reply => {
        const now = new Date().toISOString();
        const address = { doc: "story", storyId: story.id } as const;
        const receiver = structuredClone(story);
        const library = createEmptyStoryLibraryIndex(now);
        library.stories.push(createStoryLibraryEntry({ id: story.id, name: "Story", documentPath: "", now }));
        const files = new Map<string, string>([["editor/story/index.json", JSON.stringify(library)]]);
        const exists = async () => ({ ok: true, data: true });
        const fs = {
            isDirExists: exists, isFileExists: exists, createDir: exists,
            writeFileNoFollowOrCreate: async (path: string, data: string) => {
                files.set(path, data);
                return { ok: true };
            },
            readJSON: async (path: string) => ({ ok: true, data: JSON.parse(files.get(path)!) }),
        };
        const workspace = {
            project: { resolve: (...parts: (string | string[])[]) => parts.flat().join("/") },
            services: { get: (id: Services) => id === Services.FileSystem ? fs : context.services.get(id) },
        } as never;
        service.setContext(workspace);
        await service.loadLibrary();
        const land = async (index: number) => {
            const view = new Map([[projectDocumentPath(address), receiver]]);
            expect(applyProjectOp(view, address, structuredClone(ops[index]), { now }).changed).toBe(true);
            await act(async () => { service.applyLiveOp(story.id, structuredClone(ops[index]), `op-${index + 1}`); });
            expect(service.getConfirmedStoryDocument(story.id).scenes[sceneId].blocks).toEqual(receiver.scenes[sceneId].blocks);
        };
        const read = async () => {
            await service.saveStory(story.id);
            const reader = new StoryService();
            reader.setContext(workspace);
            await reader.loadLibrary();
            const saved = await reader.loadStory(story.id);
            expect(saved.scenes[sceneId].blocks).toEqual(receiver.scenes[sceneId].blocks);
        };

        const submitted = text.replace("alpha", "first");
        edit(submitted);
        close();
        expect(ops).toEqual([update("a", "first")]);
        restore();
        if (reply === "before") service.abandonPending(story.id, "op-1");
        await reopen();
        edit(text.replace("bravo", "B2"));
        close();
        expect(ops).toEqual([update("a", "first"), update("b", "B2")]);
        fireEvent.click(screen.getByLabelText("story.narralang.view.open"));
        await waitFor(() => expect(text).toContain("B2"));
        act(focus);
        edit(text.replace("B2", "bravo"));
        close();
        expect(dispose).toHaveBeenCalledTimes(3);
        if (reply === "during") service.abandonPending(story.id, "op-1");
        await land(1);
        expect(receiver.scenes[sceneId].blocks.b.payload).toEqual(note("b", "B2").payload);
        await read();
        expect(ops.slice(2)).toEqual([update("b", "bravo")]);
        await land(2);
        if (reply === "success") await land(0);
        expect(story.scenes[sceneId].blocks).toEqual(receiver.scenes[sceneId].blocks);
        expect(receiver.scenes[sceneId].blocks.b.payload).toEqual(note("b", "bravo").payload);
        await read();
        await reopen();
        expect(text).toContain(reply === "success" ? "first" : "alpha");
        if (reply !== "success") {
            const label = "workspace.shell.statusBar.saveFailed";
            fireEvent.click(screen.getByText(label));
            const copy = screen.getByRole("textbox", { name: label });
            expect(copy).toHaveProperty("readOnly", true);
            expect(copy).toHaveProperty("value", submitted);
            fireEvent.click(screen.getByRole("button", { name: "workspace.shell.team.docs.dismiss" }));
        }
        expect(screen.queryByText("workspace.shell.statusBar.saveFailed")).toBeNull();
        close();
        expect(ops).toHaveLength(3);
        expect(service.scriptDraft(story.id, sceneId)).toBeUndefined();
        expect(service.pendingScriptEdit(story.id, sceneId)).toBeNull();
        expect(service.hasPendingEdits(story.id)).toBe(false);
    });

    it.each([true, false])("settles a withdrawal made before restoration (accepted = %s)", async accepted => {
        const original = text;
        edit(text.replace("alpha", "first"));
        act(blur);
        act(focus);
        edit(original);
        close();
        expect(ops).toEqual([update("a", "first")]);
        restore();
        if (accepted) {
            await act(async () => { service.applyLiveOp(story.id, ops[0], "op-1"); });
            expect(ops.slice(1)).toEqual([update("a", "alpha")]);
            service.applyLiveOp(story.id, ops[1], "op-2");
        } else {
            service.abandonPending(story.id, "op-1");
            service.applyLiveOp(story.id, update("a", "peer"));
        }
        await reopen();
        expect(text).toContain(accepted ? "alpha" : "peer");
        expect(service.scriptDraft(story.id, sceneId)).toBeUndefined();
        expect(service.hasPendingEdits(story.id)).toBe(false);
        expect(ops).toHaveLength(accepted ? 2 : 1);
    });

    it("keeps a peer edit confirmed between a late effect and its withdrawal", async () => {
        const original = text;
        edit(text.replace("alpha", "first"));
        act(blur);
        act(focus);
        edit(original);
        close();
        restore();
        await act(async () => {
            service.applyLiveOp(story.id, ops[0], "op-1");
            service.applyLiveOp(story.id, update("a", "peer"), "peer");
        });
        await reopen();
        expect(text).toContain("peer");
        edit(text.replace("bravo", "B2"));
        close();
        expect(ops).toEqual([update("a", "first"), update("b", "B2")]);
        service.applyLiveOp(story.id, ops[1], "op-2");
        expect(service.getConfirmedStoryDocument(story.id).scenes[sceneId].blocks.a.payload).toEqual(note("a", "peer").payload);
        expect(service.hasPendingEdits(story.id)).toBe(false);
        expect(service.scriptDraft(story.id, sceneId)).toBeUndefined();
    });

    it("preserves unsent typing when the restored row belongs to a peer", async () => {
        edit(text.replace("alpha", "first"));
        act(blur);
        act(focus);
        const typing = text.replace("bravo", "B2");
        edit(typing);
        restore();
        act(() => {
            service.applyLiveOp(story.id, update("a", "peer"));
            service.abandonPending(story.id, "op-1");
        });
        expect(text).toBe(typing);
        close();
        expect(ops).toEqual([update("a", "first"), update("b", "B2")]);
        service.applyLiveOp(story.id, ops[1], "op-2");
        expect(story.scenes[sceneId].blocks.a.payload).toEqual(note("a", "peer").payload);
        expect(service.scriptDraft(story.id, sceneId)).toBeUndefined();
        expect(service.hasPendingEdits(story.id)).toBe(false);
    });
});
