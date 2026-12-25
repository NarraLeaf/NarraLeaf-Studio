import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { KERNEL_VERSION } from "@shared/authority/kernel";
import { uiEditorNudge } from "@/lib/ui-editor/commands/uiEditorNudge";
import { AgentBridgeService } from "./AgentBridgeService";
import { AgentFollowService } from "./AgentFollowService";
import { AGENT_WRITE_WAIT_MS } from "./awaitLanded";
import { TeamDocumentsService } from "../teamDocs/TeamDocumentsService";
import { TeamDocSync } from "../teamDocs/teamDocSync";
import { TeamDocWiring } from "../teamDocs/teamDocWiring";
import { TeamUndo } from "../teamDocs/teamUndo";
import { createTeamUndoReaders } from "../teamDocs/teamUndoReaders";
import type { BlueprintDocument } from "@shared/types/blueprint/document";
import { BLUEPRINT_DOCUMENT_SCHEMA_VERSION } from "@shared/types/blueprint/schema";
import { UI_DOCUMENT_SCHEMA_VERSION, type UIDocument, type UIElement, type UILayout } from "@shared/types/ui-editor/document";
import type { TranslationKey } from "@shared/i18n";
import { ensureWidgetModulesRegistered } from "@/lib/ui-editor/widget-modules/registerBuiltinWidgetModules";
import { HistoryService } from "../history/HistoryService";
import { projectHistoryScope, uiSurfaceHistoryScope } from "../history/historyScopes";
import { Services } from "../services";
import { UIDocumentService } from "../ui-editor/UIDocumentService";
import { UIEditorHistoryService } from "../ui-editor/UIEditorHistoryService";
import { LocalBlueprintService } from "../ui-editor/LocalBlueprintService";
import { UIBlueprintLifecycleCoordinator } from "../ui-editor/UIBlueprintLifecycleCoordinator";
import { applyUiPatch, readUiPatchOps, routeUiPropsPatch } from "./uiPatch";
import { assertUiRevision } from "./tools/uiTools";

/**
 * An agent's `ui_patch` on a real interface document: each operation lands through the editor's own
 * methods, the whole call is one step of undo, a failure part way leaves nothing behind, and a write
 * against a page the author changed since it was read is refused.
 */

const LABEL = { key: "workspace.history.entry.agentEdit" as TranslationKey };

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

function projectDocument(): UIDocument {
    return {
        schemaVersion: UI_DOCUMENT_SCHEMA_VERSION,
        id: "doc",
        name: "Doc",
        surfaces: [
            { id: "page", name: "Title", host: "app", kind: "appSurface", designSize: { width: 1280, height: 720 }, rootElementId: "root" },
            { id: "other", name: "Other", host: "app", kind: "appSurface", designSize: { width: 1280, height: 720 }, rootElementId: "otherRoot" },
        ],
        elements: {
            root: element("root", "nl.root", null, ["title", "box"], { width: 1280, height: 720 }),
            title: element("title", "nl.text", "root", [], { x: 10, y: 10 }, { text: "Hello", imageFill: { fit: "cover", assetId: "a" } }),
            box: element("box", "nl.container", "root", [], { x: 100, y: 100, width: 300, height: 200 }),
            otherRoot: element("otherRoot", "nl.root", null, ["otherText"], { width: 1280, height: 720 }),
            otherText: element("otherText", "nl.text", "otherRoot", [], {}, { text: "Other" }),
        },
        components: [],
        meta: {},
    } as UIDocument;
}

function createHarness() {
    let nextId = 0;
    const uidoc = new UIDocumentService();
    const history = new HistoryService();
    const uiHistory = new UIEditorHistoryService();
    const blueprintDocument: BlueprintDocument = { schemaVersion: BLUEPRINT_DOCUMENT_SCHEMA_VERSION, blueprints: {}, ownerRecords: {}, meta: {} };
    const graphDocument = { blueprintDocument };
    const context = {
        project: { resolve: (name: string) => name } as any,
        services: {
            get(serviceId: Services) {
                switch (serviceId) {
                    case Services.Uuid:
                        return { generate: () => `gen-${++nextId}` };
                    case Services.Project:
                        return { getProjectConfig: () => ({ metadata: { resolution: { width: 1280, height: 720 } } }) };
                    case Services.UIDocument:
                        return uidoc;
                    case Services.UIEditorHistory:
                        return uiHistory;
                    case Services.History:
                        return history;
                    case Services.UIGraph:
                        return { getDocument: () => graphDocument, applyGraphMutation: (mutator: (document: typeof graphDocument) => void) => mutator(graphDocument) };
                    case Services.LocalBlueprint:
                        return { applyBlueprintMutation: () => undefined, getBlueprintDocument: () => blueprintDocument };
                    case Services.UIBlueprintLifecycle:
                        return { syncFromUidoc: () => undefined };
                    default:
                        throw new Error(`Unexpected service ${serviceId}`);
                }
            },
        } as any,
        commandLineRun: false,
    };
    uidoc.setContext(context);
    history.setContext(context);
    uiHistory.setContext(context);
    (uiHistory as any).init(context);
    (uidoc as any).document = projectDocument();
    (uidoc as any).scheduleAutoSave = () => undefined;
    const steps = (scopeId: string) => history.describe().find(stack => stack.scopeId === scopeId)?.undo ?? 0;
    const snapshot = () => JSON.parse(JSON.stringify(uidoc.getDocument().elements)) as Record<string, UIElement>;
    return { uidoc, history, uiHistory, context, steps, snapshot };
}

/**
 * The same document with the real blueprint reconcile installed - the hook every interface edit runs,
 * which deletes the graph of a widget that is gone and gives a widget without one an empty graph. The
 * title page's Start button carries a click layer, which is what a careless rollback loses.
 */
function createBlueprintHarness() {
    let nextId = 0;
    const uidoc = new UIDocumentService();
    const history = new HistoryService();
    const uiHistory = new UIEditorHistoryService();
    const local = new LocalBlueprintService();
    const lifecycle = new UIBlueprintLifecycleCoordinator();
    const graphDocument = {
        blueprintDocument: { schemaVersion: BLUEPRINT_DOCUMENT_SCHEMA_VERSION, blueprints: {}, ownerRecords: {}, meta: {} } as BlueprintDocument,
    };
    let registry = { schemaVersion: 1, entries: {} };
    let saveSchema = { schemaVersion: 1, fields: {} };
    const context = {
        project: { resolve: (name: string) => name } as any,
        services: {
            get(serviceId: Services) {
                switch (serviceId) {
                    case Services.Uuid:
                        return { generate: () => `gen-${++nextId}` };
                    case Services.Project:
                        return { getProjectConfig: () => ({ metadata: { resolution: { width: 1280, height: 720 } } }) };
                    case Services.UIDocument:
                        return uidoc;
                    case Services.UIEditorHistory:
                        return uiHistory;
                    case Services.History:
                        return history;
                    case Services.UIGraph:
                        return { getDocument: () => graphDocument, applyGraphMutation: (mutator: (document: typeof graphDocument) => void) => mutator(graphDocument) };
                    case Services.LocalBlueprint:
                        return local;
                    case Services.UIBlueprintLifecycle:
                        return lifecycle;
                    case Services.VariableRegistry:
                        return { getRegistry: () => registry, replaceRegistry: (next: typeof registry) => { registry = next; } };
                    case Services.SaveSchema:
                        return { getSchema: () => saveSchema, replaceSchema: (next: typeof saveSchema) => { saveSchema = next; } };
                    default:
                        throw new Error(`Unexpected service ${serviceId}`);
                }
            },
        } as any,
        commandLineRun: false,
    };
    for (const service of [uidoc, history, uiHistory, local, lifecycle]) {
        service.setContext(context as any);
    }
    (uiHistory as any).init(context);
    const document = projectDocument();
    document.elements.root.childrenIds.push("start");
    document.elements.start = element("start", "nl.button", "root", [], { x: 40, y: 600 });
    (uidoc as any).document = document;
    (uidoc as any).scheduleAutoSave = () => undefined;
    uidoc.setAfterMutateHook(() => lifecycle.syncFromUidoc());
    lifecycle.syncFromUidoc();
    const startBlueprintId = local.getWidgetMainBlueprintId("page", "start")!;
    local.ensureEventGraph(startBlueprintId, "click", "Start the game");
    history.clearAll();
    const startBlueprint = () => graphDocument.blueprintDocument.blueprints[local.getWidgetMainBlueprintId("page", "start") ?? ""];
    const steps = (scopeId: string) => history.describe().find(stack => stack.scopeId === scopeId)?.undo ?? 0;
    const snapshot = () => JSON.parse(JSON.stringify(uidoc.getDocument().elements)) as Record<string, UIElement>;
    return { uidoc, history, local, graphDocument, startBlueprintId, startBlueprint, steps, snapshot };
}

beforeAll(async () => {
    await ensureWidgetModulesRegistered();
}, 120_000);

/** Give `id` a one-variant appearance holding `groups` (and `props` beside it), outside any undo. */
function withAppearance(uidoc: UIDocumentService, id: string, groups: unknown[], props: Record<string, unknown> = {}): void {
    const target = (uidoc as any).document.elements[id] as UIElement;
    target.props = {
        ...(target.props ?? {}),
        ...props,
        appearance: { defaultVariantId: "default", variants: [{ id: "default", name: "Default", propertyGroups: groups }] },
    };
}

/** The value of the default variant's unconditional row for `key`. */
function defaultRow(target: UIElement, key: string): unknown {
    const appearance = target.props?.appearance as any;
    const variant = appearance.variants.find((item: { id: string }) => item.id === appearance.defaultVariantId);
    const group = variant.propertyGroups.find((item: { key?: string }) => item.key === key);
    return group.rows.find((row: { conditions: unknown }) => row.conditions === null).value;
}

/** The workspace tool and editor, with a controllable reply to each real sync intent. */
async function patchClient(teamProject = true) {
    const h = createHarness();
    const bridge = new AgentBridgeService();
    const follow = new AgentFollowService();
    const team = new TeamDocumentsService();
    const get = h.context.services.get;
    h.context.services.get = (id: Services) => {
        if (id === Services.AgentFollow) return follow;
        if (id === Services.TeamDocuments) return team;
        return get(id);
    };
    bridge.setContext(h.context);
    onTestFinished(() => follow.dispose(h.context));
    await bridge.getToolNames();
    const scope = uiSurfaceHistoryScope("page");
    let calls = 0;
    const patch = (...ops: unknown[]) => bridge.handle({
        tool: "ui_patch", args: { surface: "Title", ops }, callId: `patch-${++calls}`, clientName: "test",
        policy: { writesEnabled: true, allowedImportRoots: [] }, deadline: Date.now() + 30_000,
    });
    type Reply = boolean | "permission";
    const replies: Array<(accepted: Reply) => void> = [];
    let seq = 0;
    let areas: string[] | undefined;
    let sync: TeamDocSync | undefined;

    if (teamProject) {
        // Only the UI document has a sink in this workspace.
        const wiring = new TeamDocWiring({ ...h.context, services: {
            get: (id: Services) => id === Services.UIDocument || id === Services.History ? get(id) : { setOperationSink() {} },
        } as any }, "test", "project");
        const undo = new TeamUndo({
            self: "test", history: h.history, read: createTeamUndoReaders(h.context),
            send: (doc, op, derived) => sync!.sendStep(doc, op, derived),
            applyLocally: (doc, op, derived) => wiring.apply(doc, op, derived),
            notify: () => undefined, translate: key => key,
        });
        sync = new TeamDocSync({
            instance: "test", kernel: KERNEL_VERSION, link: () => "session", isOnline: () => true,
            local: { settle: async () => {}, keep: async () => ({ revision: null }) },
            listen: () => () => {}, onConnection: () => () => {}, notify: () => {},
            state: { load: async () => ({ seq }), save: async () => {} },
            story: { snapshot: () => ({}), restore: () => {}, adoptFiles: async () => {} },
            undo,
            documents: {
                install(handler) {
                    wiring.install(handler);
                    undo.setActive(handler !== null);
                },
                apply: (...args) => wiring.apply(...args),
                abandoned: (...args) => wiring.abandoned(...args),
            },
            async call(method, params) {
                if (method === "doc.head") return { ok: true, value: { seq, kernel: KERNEL_VERSION, compatible: true, session: "session", mayEdit: true, areas } };
                if (method === "doc.effects") return { ok: true, value: { effects: [], more: false } };
                if (method !== "doc.intent") throw new Error(method);
                const accepted = await new Promise<Reply>(resolve => replies.push(resolve));
                if (accepted === "permission") {
                    return { ok: false, problem: { code: "refused", detail: "you may not edit the ui of this project" } };
                }
                return { ok: true, value: accepted
                    ? { kind: "effect", effect: { ...params, seq: ++seq, by: "test" } }
                    : { kind: "refusal", clientId: params.clientId, reason: "conflict" } };
            },
        });
        (team as any).sync = sync;
        await sync.start();
        onTestFinished(() => sync?.stop());
    }
    const refreshAreas = async (allowed: boolean) => {
        if (!sync) throw new Error("Area changes require a team project");
        sync.stop();
        areas = allowed ? ["characters", "ui"] : ["characters"];
        await sync.start();
        expect(sync.getView().areas).toContain("characters");
        expect(sync.getView().areas?.includes("ui")).toBe(allowed);
    };
    const answer = async (accepted: Reply, index = 0) => {
        await vi.waitFor(() => expect(replies.length).toBeGreaterThan(index), { interval: 1 });
        replies.splice(index, 1)[0](accepted);
        await new Promise<void>(resolve => setImmediate(resolve));
    };
    return { ...h, patch, scope, answer, replies, follow, refreshAreas, depth: () => h.steps(scope) };
}

describe("ui_patch through the workspace bridge", () => {
    const move = (element: string, x: number) => ({ op: "layout", element, x });

    async function historyClient() {
        const h = await patchClient();
        const edit = async (x: number) => {
            const call = h.patch(move("title", x));
            await h.answer(true);
            expect(await call).toMatchObject({ ok: true });
            expect(h.snapshot().title.layout.x).toBe(x);
        };
        const step = async (direction: "undo" | "redo", x: number, box = 100) => {
            expect(h.history[direction](h.scope), `${direction} to ${x}`).toBe(true);
            await h.answer(true);
            const page = h.snapshot();
            expect([page.title.layout.x, page.box.layout.x]).toEqual([x, box]);
            expect(h.replies).toHaveLength(0);
        };
        const attempt = async (accepted: boolean) => {
            const before = h.snapshot();
            const lastWrite = h.follow.getState().lastWrite;
            const call = h.patch(move("title", 200), move("box", 50));
            await vi.waitFor(() => expect(h.snapshot().box.layout.x).toBe(50));
            expect(h.snapshot().title.layout.x).toBe(200);
            await h.answer(accepted);
            const result = await call;
            if (accepted) {
                expect(result).toMatchObject({ ok: true });
                expect(h.snapshot()).toMatchObject({ title: { layout: { x: 200 } }, box: { layout: { x: 50 } } });
            } else {
                expect(result).toMatchObject({ ok: false, error: { code: "unavailable", message: expect.stringMatching(/refused/i) } });
                expect(h.snapshot()).toEqual(before);
                expect(h.follow.getState().lastWrite).toEqual(lastWrite);
            }
        };
        return { ...h, edit, step, attempt };
    }

    async function patchAndNudge(h: Awaited<ReturnType<typeof historyClient>>, count = 1) {
        const call = h.patch(move("title", 47));
        const selection = { editor: "ui" as const, surfaceId: "page", elementIds: ["title"], primaryId: "title" };
        await vi.waitFor(() => expect(h.snapshot().title.layout.x).toBe(47), { interval: 1 });
        for (let i = 1; i <= count; i++) {
            expect(uiEditorNudge(h.uidoc, "page", selection, 1, 0)).toBe(true);
            await vi.waitFor(() => expect(h.snapshot().title.layout.x).toBe(47 + i), { interval: 1 });
        }
        return { call };
    }

    it("follows effect order when a history listener edits during transaction registration", async () => {
        const h = await historyClient();
        await h.edit(20);
        const change = (x: number) => h.uidoc.runAtomicSurfaceTransaction("page", () => {
            h.uidoc.updateElementLayouts({ title: { x } });
        });
        const stop = h.history.on("changed", event => {
            if (event.scopeId !== h.scope || event.cause !== "record") return;
            stop();
            change(49);
        });
        change(48);
        expect(h.replies).toHaveLength(2);
        await h.answer(true);
        await h.answer(true);
        expect(h.snapshot().title.layout.x).toBe(48);
        for (const x of [49, 20, 10]) await h.step("undo", x);
        for (const x of [20, 49, 48]) await h.step("redo", x);
    });

    it.each(["undo", "redo"] as const)("keeps the %s branch while the UI area is restricted", async direction => {
        const h = await historyClient();
        await h.edit(20);
        if (direction === "redo") await h.step("undo", 10);
        const before = h.snapshot();
        const lastWrite = h.follow.getState().lastWrite;
        await h.refreshAreas(false);
        const result = await h.patch(move("title", 47));
        expect(result).toMatchObject({ ok: false, error: { code: "unavailable", message: expect.stringMatching(/refused/i) } });
        expect(h.follow.getState().lastWrite).toEqual(lastWrite);
        h.uidoc.updateElementLayouts({ title: { x: 21 } });
        expect(h.history[direction](h.scope)).toBe(false);
        expect(h.snapshot()).toEqual(before);
        expect(h.depth()).toBe(direction === "undo" ? 1 : 0);
        expect(h.replies).toHaveLength(0);
        await h.refreshAreas(true);
        expect(h.replies).toHaveLength(0);
        await h.step(direction, direction === "undo" ? 10 : 20);
        await h.edit(47);
        await h.step("undo", direction === "undo" ? 10 : 20);
        await h.step("redo", 47);
    });

    it.each([false, "permission"] as const)("traverses separate nudges in effect order after a refusal (%s)", async refusal => {
        const h = await historyClient();
        await h.edit(20);
        const lastWrite = h.follow.getState().lastWrite;
        const { call } = await patchAndNudge(h);
        h.history.breakMerge(h.scope);
        const selection = { editor: "ui" as const, surfaceId: "page", elementIds: ["title"], primaryId: "title" };
        expect(uiEditorNudge(h.uidoc, "page", selection, 1, 0)).toBe(true);
        await vi.waitFor(() => expect(h.replies).toHaveLength(3), { interval: 1 });
        expect(h.snapshot().title.layout.x).toBe(49);
        await h.answer(refusal);
        expect(await call).toMatchObject({ ok: false, error: { code: "unavailable" } });
        expect(h.follow.getState().lastWrite).toEqual(lastWrite);
        // The server assigns seq when it accepts each request, here 49 before 48.
        await h.answer(true, 1);
        await h.answer(true);
        expect(h.snapshot().title.layout.x).toBe(48);
        expect(h.depth()).toBe(3);
        for (const x of [49, 20, 10]) await h.step("undo", x);
        expect(h.history.undo(h.scope)).toBe(false);
        for (const x of [20, 49, 48]) await h.step("redo", x);
        expect(h.history.redo(h.scope)).toBe(false);
    });

    it("undoes a confirmed edit while an earlier transaction on another element awaits refusal", async () => {
        const h = await historyClient();
        await h.edit(20);
        const call = h.patch(move("box", 53));
        await vi.waitFor(() => expect(h.snapshot().box.layout.x).toBe(53), { interval: 1 });
        h.uidoc.updateElementLayouts({ title: { x: 21 } });
        await h.answer(true, 1);
        expect(h.history.undo(h.scope)).toBe(true);
        await h.answer(true, 1);
        expect(h.snapshot().title.layout.x).toBe(20);
        await h.answer("permission");
        expect(await call).toMatchObject({ ok: false, error: { code: "unavailable" } });
        expect(h.snapshot().box.layout.x).toBe(100);
        expect(h.depth()).toBe(1);
        await h.step("redo", 21);
    });

    it("retries each inverse in effect order when a patch lands before an earlier edit", async () => {
        const h = await historyClient();
        await h.edit(20);
        h.uidoc.updateElementLayouts({ title: { x: 21 } });
        const call = h.patch(move("title", 47));
        await vi.waitFor(() => expect(h.replies).toHaveLength(2), { interval: 1 });
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        onTestFinished(() => { vi.useRealTimers(); });
        await h.answer(true, 1);
        await h.answer(true);
        await vi.advanceTimersByTimeAsync(AGENT_WRITE_WAIT_MS);
        vi.useRealTimers();
        expect(await call).toMatchObject({ ok: true });
        expect(h.snapshot().title.layout.x).toBe(21);
        for (const direction of ["undo", "redo"] as const) {
            const x = h.snapshot().title.layout.x;
            expect(h.history[direction](h.scope)).toBe(true);
            expect(h.history.undo(h.scope)).toBe(false);
            expect(h.history.redo(h.scope)).toBe(false);
            expect(h.replies).toHaveLength(1);
            await h.answer("permission");
            expect(h.snapshot().title.layout.x).toBe(x);
            await h.step(direction, direction === "undo" ? 47 : 21);
        }
        const title = h.snapshot().title;
        title.layout.y = 500;
        h.uidoc.applyLiveOp({ op: "write-ui", parts: { elements: { title } } });
        expect(h.history.undo(h.scope)).toBe(false);
        expect(h.replies).toHaveLength(0);
        expect(h.snapshot().title).toEqual(title);
        expect(h.depth()).toBe(3);
    });

    it.each([true, false])("withdraws an RPC permission denial at capacity (nudge accepted %s)", async accepted => {
        const h = await historyClient();
        h.uiHistory.setLimit(2);
        await h.edit(20);
        await h.edit(30);
        const lastWrite = h.follow.getState().lastWrite;
        const { call } = await patchAndNudge(h);
        expect(h.history.undo(h.scope)).toBe(false);
        expect(h.replies).toHaveLength(2);
        await h.answer("permission");
        expect(await call).toMatchObject({ ok: false, error: { code: "unavailable", message: expect.stringMatching(/refused/i) } });
        expect(h.follow.getState().lastWrite).toEqual(lastWrite);
        await h.answer(accepted ? true : "permission");
        expect(h.snapshot().title.layout.x).toBe(accepted ? 48 : 30);
        expect(h.depth()).toBe(2);
        if (accepted) await h.step("undo", 30);
        await h.step("undo", 20);
        if (!accepted) await h.step("undo", 10);
        expect(h.history.undo(h.scope)).toBe(false);
        if (!accepted) await h.step("redo", 20);
        await h.step("redo", 30);
        if (accepted) await h.step("redo", 48);
        expect(h.history.redo(h.scope)).toBe(false);
    });

    it.each(["undo", "redo"] as const)("preserves the %s direction after an RPC permission denial", async direction => {
        const h = await historyClient();
        await h.edit(20);
        if (direction === "redo") await h.step("undo", 10);
        expect(h.history[direction](h.scope)).toBe(true);
        await h.answer("permission");
        expect(h.snapshot().title.layout.x).toBe(direction === "undo" ? 20 : 10);
        await h.step(direction, direction === "undo" ? 10 : 20);
        expect(h.history[direction](h.scope)).toBe(false);
    });

    it("keeps a pending predecessor out of the inverse and retries from the confirmed value", async () => {
        const h = await historyClient();
        await h.edit(20);
        const { call } = await patchAndNudge(h);
        expect(h.history.undo(h.scope)).toBe(false);
        expect(h.replies).toHaveLength(2);
        expect(h.snapshot().title.layout.x).toBe(48);
        await h.answer(false);
        expect(await call).toMatchObject({ ok: false, error: { code: "unavailable" } });
        await h.answer(true);
        await h.step("undo", 20);
        await h.step("undo", 10);
        expect(h.history.undo(h.scope)).toBe(false);
        await h.step("redo", 20);
        await h.step("redo", 48);
        expect(h.history.redo(h.scope)).toBe(false);
    });

    it.each(["undo", "redo"] as const)("retries a refused %s before continuing the redo branch", async direction => {
        const h = await historyClient();
        await h.edit(20);
        await h.edit(30);
        await h.step("undo", 20);
        if (direction === "redo") await h.step("undo", 10);
        for (let attempt = 0; attempt < 2; attempt++) {
            expect(h.history[direction](h.scope)).toBe(true);
            await h.answer(false);
            expect(h.snapshot().title.layout.x).toBe(direction === "undo" ? 20 : 10);
            expect(h.history[direction === "undo" ? "canUndo" : "canRedo"](h.scope)).toBe(true);
        }
        await h.step(direction, direction === "undo" ? 10 : 20);
        if (direction === "undo") await h.step("redo", 20);
        await h.step("redo", 30);
        expect(h.history.redo(h.scope)).toBe(false);
    });

    it.each([0, 1])("leaves no undo or redo after both writes are refused (first reply %i)", async first => {
        const h = await historyClient();
        const { call } = await patchAndNudge(h);
        await h.answer(false, first);
        await h.answer(false);
        expect(await call).toMatchObject({ ok: false, error: { code: "unavailable" } });
        expect(h.snapshot().title.layout.x).toBe(10);
        expect(h.depth()).toBe(0);
        expect(h.history.undo(h.scope)).toBe(false);
        expect(h.history.redo(h.scope)).toBe(false);
        expect(h.replies).toHaveLength(0);
    });

    it("preserves a redo branch after refusing the patch and both folded nudges", async () => {
        const h = await historyClient();
        for (const x of [20, 34, 40]) await h.edit(x);
        await h.step("undo", 34);
        await h.step("undo", 20);
        const { call } = await patchAndNudge(h, 2);
        await h.answer(false);
        expect(await call).toMatchObject({ ok: false });
        await h.answer(false);
        expect(h.history.canRedo(h.scope)).toBe(false);
        await h.answer(false);
        expect(h.depth()).toBe(1);
        await h.step("redo", 34);
        await h.step("redo", 40);
        expect(h.history.redo(h.scope)).toBe(false);
    });

    it.each([1, 100])("retains every confirmed step after two refusals at capacity %i", async limit => {
        const h = await historyClient();
        h.uiHistory.setLimit(limit);
        for (let x = 11; x <= 10 + limit; x++) await h.edit(x);
        const { call } = await patchAndNudge(h);
        await h.answer(false);
        expect(await call).toMatchObject({ ok: false });
        await h.answer(false);
        expect(h.depth()).toBe(limit);
        for (let x = 9 + limit; x >= 10; x--) await h.step("undo", x);
        expect(h.history.undo(h.scope)).toBe(false);
        await h.step("redo", 11);
    });

    it("undoes only the nudges after a collaborator changed the same record", async () => {
        const h = await historyClient();
        await h.edit(20);
        const denied = h.patch(move("title", 47));
        await h.answer("permission");
        expect(await denied).toMatchObject({ ok: false, error: { code: "unavailable" } });
        await h.edit(47);
        const selection = { editor: "ui" as const, surfaceId: "page", elementIds: ["title"], primaryId: "title" };
        expect(uiEditorNudge(h.uidoc, "page", selection, 1, 0)).toBe(true);
        await h.answer(true);
        expect(h.snapshot().title.layout.x).toBe(48);
        const title = h.snapshot().title;
        title.layout.x = 77;
        h.uidoc.applyLiveOp({ op: "write-ui", parts: { elements: { title } } });
        expect(uiEditorNudge(h.uidoc, "page", selection, 1, 0)).toBe(true);
        await h.answer(true);
        expect(h.snapshot().title.layout.x).toBe(78);
        await h.step("undo", 77);
        expect(h.history.undo(h.scope)).toBe(false);
        expect(h.replies).toHaveLength(0);
        expect(h.depth()).toBe(3);
        await h.step("redo", 78);
    });

    it.each([
        { first: 48, last: 49, limit: 100 },
        { first: 49, last: 48, limit: 100 },
        { first: 48, last: 49, limit: 1 },
    ])("keeps a confirmed patch between nudges in effect order $first, 47, $last at capacity $limit", async ({ first, last, limit }) => {
        const h = await historyClient();
        h.uiHistory.setLimit(limit);
        await h.edit(20);
        const denied = h.patch(move("title", 47));
        await h.answer("permission");
        expect(await denied).toMatchObject({ ok: false, error: { code: "unavailable" } });
        const { call } = await patchAndNudge(h, 2);
        expect(h.history.undo(h.scope)).toBe(false);
        expect(h.replies).toHaveLength(3);
        await h.answer(true, first === 48 ? 1 : 2);
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        onTestFinished(() => { vi.useRealTimers(); });
        await h.answer(true);
        await h.answer(true);
        await vi.advanceTimersByTimeAsync(AGENT_WRITE_WAIT_MS);
        expect(await call).toMatchObject({ ok: true });
        expect(h.snapshot().title.layout.x).toBe(last);
        for (const x of [47, first, 20, 10].slice(0, limit)) await h.step("undo", x);
        expect(h.history.undo(h.scope)).toBe(false);
        for (const x of [20, first, 47, last].slice(-limit)) await h.step("redo", x);
        expect(h.history.redo(h.scope)).toBe(false);
        expect(h.replies).toHaveLength(0);
    });

    it.each([
        { first: 0, acceptFirst: true, acceptLast: false, end: 48 },
        { first: 0, acceptFirst: false, acceptLast: true, end: 49 },
        { first: 1, acceptFirst: true, acceptLast: true, end: 48 },
        { first: 1, acceptFirst: false, acceptLast: true, end: 48 },
    ])("keeps the landed parts of a folded gesture %j", async ({ first, acceptFirst, acceptLast, end }) => {
        const h = await historyClient();
        await h.edit(20);
        const { call } = await patchAndNudge(h, 2);
        await h.answer(false);
        expect(await call).toMatchObject({ ok: false });
        await h.answer(acceptFirst, first);
        await h.answer(acceptLast);
        expect(h.snapshot().title.layout.x).toBe(end);
        expect(h.depth()).toBe(2);
        await h.step("undo", 20);
        await h.step("undo", 10);
        await h.step("redo", 20);
        await h.step("redo", end);
        expect(h.history.redo(h.scope)).toBe(false);
    });

    it.each([true, false])("settles an already undone gesture without losing valid redo steps (accepted = %s)", async accepted => {
        const h = await historyClient();
        await h.edit(20);
        await h.edit(34);
        await h.step("undo", 20);
        const { call } = await patchAndNudge(h);
        await h.answer(false);
        expect(await call).toMatchObject({ ok: false });
        expect(h.history.undo(h.scope)).toBe(true);
        await h.answer(accepted);
        await h.answer(true);
        expect(h.snapshot().title.layout.x).toBe(20);
        await h.step("redo", accepted ? 48 : 34);
        expect(h.history.redo(h.scope)).toBe(false);
    });

    it.each([false, true])("branches from an existing redo history only on confirmation (accepted = %s)", async accepted => {
        const h = await historyClient();
        for (const x of [20, 30, 40]) await h.edit(x);
        await h.step("undo", 30);
        await h.step("undo", 20);
        expect(h.history.canRedo(h.scope)).toBe(true);
        await h.attempt(accepted);
        expect(h.depth()).toBe(accepted ? 2 : 1);
        expect.soft(h.history.canRedo(h.scope)).toBe(!accepted);
        if (accepted) {
            expect(h.history.redo(h.scope)).toBe(false);
            await h.step("undo", 20);
            await h.step("redo", 200, 50);
        } else {
            await h.step("redo", 30);
            await h.step("redo", 40);
            for (const x of [30, 20, 10]) await h.step("undo", x);
            expect(h.history.undo(h.scope)).toBe(false);
            for (const x of [20, 30, 40]) await h.step("redo", x);
        }
        expect(h.history.redo(h.scope)).toBe(false);
        expect(h.replies).toHaveLength(0);
    });

    it.each([false, true])("trims a full undo history only on confirmation (accepted = %s)", async accepted => {
        const h = await historyClient();
        const limit = h.history.getLimit();
        for (let x = 11; x <= 10 + limit; x++) await h.edit(x);
        expect(h.depth()).toBe(limit);
        await h.attempt(accepted);
        expect.soft(h.depth()).toBe(limit);
        const oldest = accepted ? 11 : 10;
        for (let x = oldest + limit - 1; x >= oldest; x--) await h.step("undo", x);
        expect(h.history.undo(h.scope)).toBe(false);
        for (let x = oldest + 1; x <= 10 + limit; x++) await h.step("redo", x);
        if (accepted) await h.step("redo", 200, 50);
        expect(h.history.redo(h.scope)).toBe(false);
        expect(h.replies).toHaveLength(0);
    });

    it.each([
        { edit: "nudge", receipt: "edit first" },
        { edit: "nudge", receipt: "refusal first" },
        { edit: "absolute", receipt: "edit first" },
        { edit: "merged nudges", receipt: "edit first" },
        { edit: "merged nudges", receipt: "refusal first" },
        { edit: "merged nudges", receipt: "accepted" },
    ])("undoes a concurrent $edit from the server's baseline ($receipt)", async ({ edit, receipt }) => {
        const h = await historyClient();
        await h.edit(20);
        await h.edit(30);
        await h.step("undo", 20);
        expect(h.history.canRedo(h.scope)).toBe(true);
        const accepted = receipt === "accepted";
        const call = h.patch(move("title", 25), move("box", 50));
        await vi.waitFor(() => expect(h.snapshot().box.layout.x).toBe(50));
        const selection = { editor: "ui" as const, surfaceId: "page", elementIds: ["title"], primaryId: "title" };
        const moves = edit === "merged nudges" ? 2 : 1;
        for (let i = 1; i <= moves; i++) {
            if (edit === "absolute") h.uidoc.updateElementLayouts({ title: { x: 26 } });
            else expect(uiEditorNudge(h.uidoc, "page", selection, 1, 0)).toBe(true);
            await vi.waitFor(() => expect(h.snapshot().title.layout.x).toBe(25 + i), { interval: 1 });
        }
        if (receipt === "edit first") await h.answer(true, 1);
        if (accepted) {
            // The later nudge already covers the accepted patch on screen.
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            onTestFinished(() => { vi.useRealTimers(); });
        }
        await h.answer(accepted);
        if (accepted) await vi.advanceTimersByTimeAsync(AGENT_WRITE_WAIT_MS);
        expect(await call).toMatchObject(accepted ? { ok: true } : { ok: false, error: { code: "unavailable" } });
        for (let i = receipt === "edit first" ? 1 : 0; i < moves; i++) await h.answer(true);
        expect(h.replies).toHaveLength(0);
        const box = accepted ? 50 : 100;
        expect(h.snapshot()).toMatchObject({ title: { layout: { x: 25 + moves } }, box: { layout: { x: box } } });
        expect(h.depth()).toBe(accepted ? 3 : 2);
        expect(h.history.redo(h.scope)).toBe(false);
        if (accepted) await h.step("undo", 25, 50);
        await h.step("undo", 20);
        await h.step("undo", 10);
        expect(h.history.undo(h.scope)).toBe(false);
        await h.step("redo", 20);
        if (accepted) await h.step("redo", 25, 50);
        await h.step("redo", 25 + moves, box);
        expect(h.history.redo(h.scope)).toBe(false);
    });

    it("can undo a redrawn edit while its own confirmation is still pending", async () => {
        const h = await historyClient();
        await h.edit(20);
        const call = h.patch(move("title", 25), move("box", 50));
        await vi.waitFor(() => expect(h.snapshot().box.layout.x).toBe(50));
        h.uidoc.updateElementLayouts({ title: { x: 26 } });
        await h.answer(false);
        expect(await call).toMatchObject({ ok: false });
        expect(h.snapshot()).toMatchObject({ title: { layout: { x: 26 } }, box: { layout: { x: 100 } } });
        expect(h.history.undo(h.scope)).toBe(true);
        await h.answer(true);
        await h.answer(true);
        expect(h.snapshot().title.layout.x).toBe(20);
        await h.step("undo", 10);
        expect(h.history.undo(h.scope)).toBe(false);
        await h.step("redo", 20);
        await h.step("redo", 26);
        expect(h.history.redo(h.scope)).toBe(false);
    });

    it("rebases each record first touched in a folded gesture", async () => {
        const h = await historyClient();
        await h.edit(20);
        const call = h.patch(move("title", 25), move("box", 50));
        await vi.waitFor(() => expect(h.snapshot().box.layout.x).toBe(50));
        const gesture = { mergeKey: "drag" };
        h.uidoc.updateElementLayouts({ title: { x: 26 } }, gesture);
        await vi.waitFor(() => expect(h.snapshot().title.layout.x).toBe(26), { interval: 1 });
        h.uidoc.updateElementLayouts({ title: { x: 27 }, box: { x: 55 } }, gesture);
        await h.answer(false);
        expect(await call).toMatchObject({ ok: false });
        await h.answer(true);
        await h.answer(true);
        expect(h.depth()).toBe(2);
        await h.step("undo", 20);
        await h.step("undo", 10);
        expect(h.history.undo(h.scope)).toBe(false);
        await h.step("redo", 20);
        await h.step("redo", 27, 55);
        expect(h.history.redo(h.scope)).toBe(false);
    });

    it("keeps a later confirmed branch when the earlier tool transaction is refused", async () => {
        const h = await historyClient();
        await h.edit(20);
        await h.edit(30);
        await h.step("undo", 20);
        const call = h.patch(move("title", 25), move("box", 50));
        await vi.waitFor(() => expect(h.snapshot().box.layout.x).toBe(50));
        h.uidoc.runAtomicSurfaceTransaction("page", () => h.uidoc.updateElementLayouts({ title: { x: 40 } }));
        await h.answer(true, 1);
        await h.answer(false);
        expect(await call).toMatchObject({ ok: false });
        expect(h.snapshot()).toMatchObject({ title: { layout: { x: 40 } }, box: { layout: { x: 100 } } });
        expect(h.history.redo(h.scope)).toBe(false);
        await h.step("undo", 20);
        await h.step("undo", 10);
        expect(h.history.undo(h.scope)).toBe(false);
        await h.step("redo", 20);
        await h.step("redo", 40);
        expect(h.history.redo(h.scope)).toBe(false);
        expect(h.replies).toHaveLength(0);
    });

    it("reports a refused transaction as a failure and drops its undo after rolling the page back", async () => {
        const h = await patchClient();
        const before = h.snapshot();
        const call = h.patch(move("title", 20), move("box", 50));
        await vi.waitFor(() => expect(h.snapshot().box.layout.x).toBe(50));
        expect(h.replies).toHaveLength(1);
        await h.answer(false);
        const result = await call;
        expect(h.snapshot()).toEqual(before);
        expect.soft(result.ok ? result.content : result.error).toMatchObject({ code: "unavailable", message: expect.stringMatching(/refused/i) });
        expect.soft(result.ok).toBe(false);
        expect.soft(h.depth()).toBe(0);
        expect.soft(h.history.canRedo(h.scope)).toBe(false);
        expect.soft(h.follow.getState().lastWrite).toBeNull();
    });

    it("keeps confirmed steps on both sides of a refused transaction in the same stack", async () => {
        const h = await patchClient();
        const first = h.patch(move("title", 20));
        await h.answer(true);
        expect(await first).toMatchObject({ ok: true, content: [{ text: expect.not.stringContaining("10 seconds") }] });
        expect(h.depth()).toBe(1);
        const refused = h.patch(move("box", 50), move("title", 25));
        await vi.waitFor(() => expect(h.snapshot().box.layout.x).toBe(50));
        h.uidoc.runAtomicSurfaceTransaction("page", () => h.uidoc.updateElementLayouts({ title: { x: 30 } }));
        await h.answer(true, 1);
        await h.answer(false);
        expect.soft(await refused).toMatchObject({ ok: false });
        expect(h.snapshot().box.layout.x).toBe(100);
        expect(h.snapshot().title.layout.x).toBe(30);
        expect.soft(h.depth()).toBe(2);
        for (const x of [20, 10]) {
            expect(h.history.undo(h.scope)).toBe(true);
            await h.answer(true);
            expect(h.snapshot().title.layout.x).toBe(x);
        }
        expect(h.depth()).toBe(0);
        expect(h.history.redo(h.scope)).toBe(true);
        await h.answer(true);
        expect(h.snapshot().title.layout.x).toBe(20);
    });

    it.each([true, false])("keeps a timed-out write pending until its reply (accepted = %s)", async accepted => {
        const h = await patchClient();
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        onTestFinished(() => { vi.useRealTimers(); });
        const call = h.patch(move("box", 50));
        await vi.advanceTimersByTimeAsync(AGENT_WRITE_WAIT_MS);
        expect(await call).toMatchObject({ ok: true, content: [{ text: expect.stringMatching(/10 seconds/) }] });
        expect(h.snapshot().box.layout.x).toBe(50);
        expect(h.depth()).toBe(1);
        await h.answer(accepted);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.snapshot().box.layout.x).toBe(accepted ? 50 : 100);
        expect(h.depth()).toBe(accepted ? 1 : 0);
    });

    it("sends nothing and records nothing on an atomic failure", async () => {
        const h = await patchClient();
        const before = h.snapshot();
        expect(await h.patch(move("title", 20), { op: "delete", element: "missing" })).toMatchObject({ ok: false, error: { code: "not_found" } });
        expect(h.replies).toHaveLength(0);
        expect(h.snapshot()).toEqual(before);
        expect(h.depth()).toBe(0);
    });

    it("applies a local patch as one undoable step", async () => {
        const h = await patchClient(false);
        const before = h.snapshot();
        expect(await h.patch(move("title", 20), move("box", 50))).toMatchObject({ ok: true });
        expect(h.snapshot().box.layout.x).toBe(50);
        expect(h.depth()).toBe(1);
        expect(h.history.undo(h.scope)).toBe(true);
        expect(h.snapshot()).toEqual(before);
    });
});

describe("applyUiPatch", () => {
    it("lands every operation through the editor's methods, as one undo step", () => {
        const { uidoc, history, steps, snapshot } = createHarness();
        const before = snapshot();
        const outcome = applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "title", props: { text: "Welcome", "imageFill.assetId": "b" } },
            {
                op: "layout",
                element: "box",
                x: 40,
                width: 500,
                widthSizing: "fill",
                heightSizing: "hug",
                positioning: "absolute",
            },
            { op: "rename", element: "box", name: "Panel" },
            { op: "add", parent: "Panel", type: "nl.text", id: "caption", name: "Caption", props: { text: "New" }, x: 5, y: 6 },
            { op: "move", element: "title", parent: "Panel", index: 0 },
        ]), LABEL);

        const doc = uidoc.getDocument();
        expect(doc.elements.title.props).toMatchObject({ text: "Welcome", imageFill: { fit: "cover", assetId: "b" } });
        expect(doc.elements.box.layout).toMatchObject({
            x: 40,
            width: 500,
            widthSizing: "fill",
            heightSizing: "hug",
            positioning: "absolute",
        });
        expect(doc.elements.box.name).toBe("Panel");
        expect(doc.elements.caption).toMatchObject({ type: "nl.text", name: "Caption", parentId: "box" });
        expect(doc.elements.caption.props).toMatchObject({ text: "New" });
        expect(doc.elements.box.childrenIds).toEqual(["title", "caption"]);
        expect(outcome.created).toEqual([expect.objectContaining({ id: "caption", type: "nl.text", path: "root / Panel / Caption" })]);

        const scope = uiSurfaceHistoryScope("page");
        expect(steps(scope)).toBe(1);
        expect(history.peekUndo(scope)).toEqual(LABEL);
        expect(history.undo(scope)).toBe(true);
        expect(snapshot()).toEqual(before);
        expect(history.redo(scope)).toBe(true);
        expect(uidoc.getDocument().elements.caption?.name).toBe("Caption");
    });

    it("leaves the document as it was, and no step, when an operation fails part way", () => {
        const { uidoc, steps, snapshot } = createHarness();
        const before = snapshot();
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "title", props: { text: "Changed" } },
            { op: "delete", element: "nothing-by-this-name" },
        ]), LABEL)).toThrow(expect.objectContaining({ code: "not_found" }));
        expect(snapshot()).toEqual(before);
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(0);
    });

    it("cannot reach another page's elements", () => {
        const { uidoc } = createHarness();
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "otherText", props: { text: "x" } },
        ]), LABEL)).toThrow(expect.objectContaining({ code: "not_found" }));
    });

    it("refuses an unknown widget type with the operation's index", () => {
        const { uidoc } = createHarness();
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "add", type: "nl.nope" },
        ]), LABEL)).toThrow(/ops\[0\]/);
    });

    it("routes `layout.*` to the element's layout, dotted or nested, so hiding an element hides it", () => {
        const { uidoc, steps } = createHarness();
        applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "box", props: { "layout.visible": false } },
            { op: "set", element: "title", props: { layout: { opacity: 0.5, visible: false } } },
        ]), LABEL);
        const doc = uidoc.getDocument();
        expect(doc.elements.box.layout.visible).toBe(false);
        expect(doc.elements.box.props?.layout).toBeUndefined();
        expect(doc.elements.title.layout).toMatchObject({ opacity: 0.5, visible: false });
        expect(doc.elements.title.props?.layout).toBeUndefined();
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(1);
    });

    it("splits a patch by bag on the first segment, as the `.ui` format does", () => {
        const target = element("t", "nl.text", null, [], {}, { imageFill: { fit: "cover", assetId: "a" } });
        expect(routeUiPropsPatch(target, {
            "layout.visible": false,
            "style.mixBlendMode": "screen",
            extra: { note: 1 },
            "imageFill.assetId": "b",
            "props.layout": "kept as a prop",
        })).toEqual({
            props: { imageFill: { fit: "cover", assetId: "b" }, layout: "kept as a prop" },
            layout: { visible: false },
            style: { mixBlendMode: "screen" },
            extra: { note: 1 },
            element: {},
        });
        expect(() => routeUiPropsPatch(target, { "layout.visibel": false })).toThrow(/layout has no "visibel"/);
        expect(() => routeUiPropsPatch(target, { "layout.visible": "no" })).toThrow(/true or false/);
        expect(() => routeUiPropsPatch(target, { layout: false })).toThrow(/takes an object/);
    });

    it("writes `style.*` as CSS overrides, a null removing one", () => {
        const { uidoc } = createHarness();
        applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "box", props: { "style.mixBlendMode": "screen", "style.filter": "blur(2px)" } },
        ]), LABEL);
        expect(uidoc.getDocument().elements.box.style).toEqual({ mixBlendMode: "screen", filter: "blur(2px)" });
        applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "box", props: { style: { filter: null } } },
        ]), LABEL);
        expect(uidoc.getDocument().elements.box.style).toEqual({ mixBlendMode: "screen" });
    });

    it("refuses a prop the widget does not know instead of storing it, pointing a bare layout key at `layout.`", () => {
        const { uidoc, steps, snapshot } = createHarness();
        const before = snapshot();
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "box", props: { visible: false } },
        ]), LABEL)).toThrow(expect.objectContaining({ code: "invalid_args", message: expect.stringMatching(/no prop "visible".*layout\.visible/) }));
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "box", props: { noSuchProp: 1 } },
        ]), LABEL)).toThrow(expect.objectContaining({ code: "invalid_args", message: expect.stringMatching(/nl\.container has no prop "noSuchProp"/) }));
        expect(snapshot()).toEqual(before);
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(0);
    });

    it("refuses a word a prop's list does not have, naming the words it takes", () => {
        const { uidoc, steps, snapshot } = createHarness();
        const before = snapshot();
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "title", props: { textWrapMode: "char" } },
        ]), LABEL)).toThrow(expect.objectContaining({
            code: "invalid_args",
            message: expect.stringContaining('textWrapMode is "char"; it takes one of: word, character, nowrap'),
        }));
        expect(snapshot()).toEqual(before);
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(0);

        applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "title", props: { textWrapMode: "character" } },
        ]), LABEL);
        expect(uidoc.getDocument().elements.title.props?.textWrapMode).toBe("character");
    });

    it("skips an operation that changes nothing and names it, recording no step for a call of nothing else", () => {
        const { uidoc, steps } = createHarness();
        for (const op of [
            { op: "set", element: "title", props: { text: "Hello" } },
            { op: "set", element: "box", props: { "layout.visible": true } },
            { op: "layout", element: "box", x: 100 },
            { op: "rename", element: "box", name: "box" },
            { op: "move", element: "box", parent: "root", index: 1 },
        ]) {
            const outcome = applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([op]), LABEL);
            expect(outcome.skipped).toEqual([expect.objectContaining({ op: 0, kind: op.op, reason: expect.stringMatching(/changes nothing/) })]);
        }
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(0);
    });

    it("applies the rest of a call when one operation is already done, as one step", () => {
        const { uidoc, steps } = createHarness();
        const outcome = applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "title", props: { text: "Welcome" } },
            { op: "set", element: "box", props: { "layout.visible": true } },
            { op: "layout", element: "box", x: 40 },
        ]), LABEL);
        expect(outcome.skipped.map(item => item.op)).toEqual([1]);
        const doc = uidoc.getDocument();
        expect(doc.elements.title.props?.text).toBe("Welcome");
        expect(doc.elements.box.layout.x).toBe(40);
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(1);
    });

    it("still refuses the whole call for a mistake, even after an operation that was skipped", () => {
        const { uidoc, steps, snapshot } = createHarness();
        const before = snapshot();
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "title", props: { text: "Hello" } },
            { op: "set", element: "box", props: { text: "x" } },
            { op: "set", element: "title", props: { text: "Changed" } },
        ]), LABEL)).toThrow(expect.objectContaining({ code: "invalid_args" }));
        expect(snapshot()).toEqual(before);
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(0);
    });

    it("checks a dry run like the real call and writes nothing", () => {
        const { uidoc, steps, snapshot } = createHarness();
        const before = snapshot();
        const revision = uidoc.getSurfaceContentRevision("page");
        const outcome = applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "add", type: "nl.text", id: "caption", name: "Caption", props: { text: "New" } },
            { op: "set", element: "box", props: { "layout.visible": false } },
        ]), LABEL, { dryRun: true });
        expect(outcome.created).toEqual([expect.objectContaining({ id: "caption" })]);
        expect(snapshot()).toEqual(before);
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(0);
        expect(uidoc.getSurfaceContentRevision("page")).toBe(revision);
        expect(applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "box", props: { "layout.visible": true } },
        ]), LABEL, { dryRun: true }).skipped).toEqual([expect.objectContaining({ op: 0 })]);
    });

    it("draws the size and colour a new text is given, not the ones its appearance was made with", () => {
        const { uidoc } = createHarness();
        applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "add", type: "nl.text", id: "label", props: { text: "Hi", fontSize: 30, color: "#ff0000" } },
        ]), LABEL);
        const label = uidoc.getDocument().elements.label;
        expect(label.props).toMatchObject({ fontSize: 30, color: "#ff0000" });
        // The text is painted from these rows; before, they kept 16 px and the default colour.
        expect(defaultRow(label, "fontSize")).toBe(30);
        expect(defaultRow(label, "color")).toBe("#ff0000");
    });

    it("sets the unconditional row of a written prop and leaves a hover row alone", () => {
        const { uidoc } = createHarness();
        withAppearance(uidoc, "title", [
            { key: "fontSize", rows: [{ conditions: null, value: 16 }, { conditions: { hovered: true }, value: 20 }] },
            { key: "color", rows: [{ conditions: null, value: "#ffffff" }] },
        ]);
        applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "title", props: { fontSize: 24 } },
        ]), LABEL);
        const groups = (uidoc.getDocument().elements.title.props!.appearance as any).variants[0].propertyGroups;
        expect(groups[0].rows).toEqual([{ conditions: null, value: 24 }, { conditions: { hovered: true }, value: 20 }]);
        expect(groups[1].rows).toEqual([{ conditions: null, value: "#ffffff" }]);
    });

    it("brings a row already out of step with its prop back in step, rather than reporting no change", () => {
        const { uidoc } = createHarness();
        withAppearance(uidoc, "title", [{ key: "fontSize", rows: [{ conditions: null, value: 16 }] }], { fontSize: 26 });
        applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "title", props: { fontSize: 26 } },
        ]), LABEL);
        expect(defaultRow(uidoc.getDocument().elements.title, "fontSize")).toBe(26);
    });

    it("sets the row of an effect the write changed, and not of one it carried along", () => {
        const { uidoc } = createHarness();
        withAppearance(uidoc, "title", [
            { key: "effectBlur", rows: [{ conditions: null, value: 0 }] },
            { key: "effectBlend", rows: [{ conditions: null, value: "multiply" }] },
        ], { effects: { effectBlur: 0, effectBlend: "" } });
        applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "title", props: { "effects.effectBlur": 4 } },
        ]), LABEL);
        const title = uidoc.getDocument().elements.title;
        expect(defaultRow(title, "effectBlur")).toBe(4);
        expect(defaultRow(title, "effectBlend")).toBe("multiply");
    });

    it("rebuilds the bare keys of an appearance written whole from the props they repeat", () => {
        const { uidoc } = createHarness();
        applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            {
                op: "set",
                element: "title",
                props: { fontSize: 40, appearance: { defaultVariantId: "default", variants: [{ id: "default", name: "Default", propertyGroups: ["fontSize"] }] } },
            },
        ]), LABEL);
        expect((uidoc.getDocument().elements.title.props!.appearance as any).variants[0].propertyGroups).toEqual([
            { key: "fontSize", rows: [{ conditions: null, value: 40 }] },
        ]);
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "title", props: { appearance: { defaultVariantId: "default", variants: [{ id: "default", name: "Default", propertyGroups: ["noSuchProp"] }] } } },
        ]), LABEL)).toThrow(/"noSuchProp" as a bare key/);
    });

    it("refuses deleting the page root", () => {
        const { uidoc } = createHarness();
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "delete", element: "root" },
        ]), LABEL)).toThrow(/root/);
    });
});

describe("applyUiPatch with the blueprint reconcile installed", () => {
    it("leaves a widget's graph alone on a dry run that deletes the widget", () => {
        const { uidoc, graphDocument, startBlueprintId, startBlueprint, steps, snapshot } = createBlueprintHarness();
        const before = JSON.stringify(graphDocument.blueprintDocument);
        const elements = snapshot();
        const revision = uidoc.getRevision();
        const outcome = applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "delete", element: "start" },
        ]), LABEL, { dryRun: true });
        expect(outcome.deleted).toEqual(["start"]);
        expect(startBlueprint()?.id).toBe(startBlueprintId);
        expect(startBlueprint()?.graphs.eventIds).toEqual(["click"]);
        expect(JSON.stringify(graphDocument.blueprintDocument)).toBe(before);
        expect(snapshot()).toEqual(elements);
        expect(uidoc.getRevision()).toBe(revision);
        expect(uidoc.isDirty()).toBe(false);
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(0);
    });

    it("puts a deleted widget's graph back when a later operation fails", () => {
        const { uidoc, graphDocument, startBlueprint, steps, snapshot } = createBlueprintHarness();
        const before = JSON.stringify(graphDocument.blueprintDocument);
        const elements = snapshot();
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "delete", element: "start" },
            { op: "set", element: "title", props: { text: "Changed" } },
            { op: "rename", element: "nothing-by-this-name", name: "x" },
        ]), LABEL)).toThrow(expect.objectContaining({ code: "not_found", message: expect.stringContaining("ops[2]") }));
        expect(snapshot()).toEqual(elements);
        expect(startBlueprint()?.graphs.eventIds).toEqual(["click"]);
        expect(JSON.stringify(graphDocument.blueprintDocument)).toBe(before);
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(0);
    });

    it("takes a real delete back with its graph, in one undo", () => {
        const { uidoc, history, startBlueprint, steps } = createBlueprintHarness();
        applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([{ op: "delete", element: "start" }]), LABEL);
        expect(uidoc.getDocument().elements.start).toBeUndefined();
        expect(startBlueprint()).toBeUndefined();
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(1);
        expect(history.undo(uiSurfaceHistoryScope("page"))).toBe(true);
        expect(uidoc.getDocument().elements.start).toBeDefined();
        expect(startBlueprint()?.graphs.eventIds).toEqual(["click"]);
    });
});

function withSaveSlotComponent(uidoc: UIDocumentService): void {
    const doc = uidoc.getDocument();
    doc.components = [{
        id: "slotDef",
        name: "Save slot",
        rootElementId: "slotRoot",
        params: [
            { id: "slot", name: "Slot", type: "string", defaultValue: "1" },
            { id: "mode", name: "Mode", type: "string", defaultValue: "save" },
            { id: "caption", name: "Caption", type: "text", defaultValue: "" },
        ],
        elements: { slotRoot: element("slotRoot", "nl.container", null, [], { width: 385, height: 273 }) },
    }];
}

describe("applyUiPatch page settings", () => {
    it("writes a page setting, dotted or whole, as one undo step that takes it back", () => {
        const { uidoc, history, steps } = createHarness();
        applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "setting", key: "backgroundColor", value: "transparent" },
            { op: "setting", key: "pageAnimation.enter", value: "fade" },
        ]), LABEL);
        const surface = () => uidoc.getDocument().surfaces.find(item => item.id === "page")!;
        expect(surface().settings).toEqual({ backgroundColor: "transparent", pageAnimation: { enter: "fade" } });
        const scope = uiSurfaceHistoryScope("page");
        expect(steps(scope)).toBe(1);
        expect(history.undo(scope)).toBe(true);
        expect(surface().settings).toBeUndefined();
    });

    it("takes a setting away with null, and skips one already held", () => {
        const { uidoc } = createHarness();
        const target = { kind: "surface", surfaceId: "page" } as const;
        applyUiPatch(uidoc, target, readUiPatchOps([{ op: "setting", key: "backgroundColor", value: "#202020" }]), LABEL);
        const again = applyUiPatch(uidoc, target, readUiPatchOps([{ op: "setting", key: "backgroundColor", value: "#202020" }]), LABEL);
        expect(again.skipped).toEqual([expect.objectContaining({ op: 0, kind: "setting" })]);
        applyUiPatch(uidoc, target, readUiPatchOps([{ op: "setting", key: "backgroundColor", value: null }]), LABEL);
        expect(uidoc.getDocument().surfaces.find(item => item.id === "page")!.settings).toBeUndefined();
    });

    it("checks a setting in a dry run and writes nothing", () => {
        const { uidoc, steps } = createHarness();
        applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "setting", key: "backgroundColor", value: "transparent" },
        ]), LABEL, { dryRun: true });
        expect(uidoc.getDocument().surfaces.find(item => item.id === "page")!.settings).toBeUndefined();
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(0);
    });

    it("refuses a setting a page does not have, a wrong shape, and a component target", () => {
        const { uidoc } = createHarness();
        withSaveSlotComponent(uidoc);
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "setting", key: "backgroundColour", value: "red" },
        ]), LABEL)).toThrow(expect.objectContaining({ code: "invalid_args", message: expect.stringMatching(/no setting "backgroundColour".*backgroundColor/) }));
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "setting", key: "backgroundColor", value: 3 },
        ]), LABEL)).toThrow(/colour string/);
        expect(() => applyUiPatch(uidoc, { kind: "component", componentId: "slotDef" }, readUiPatchOps([
            { op: "setting", key: "backgroundColor", value: "red" },
        ]), LABEL)).toThrow(/component has no page settings/);
    });
});

describe("applyUiPatch component params", () => {
    it("places a component with its params, as a `.ui` component line gives them", () => {
        const { uidoc } = createHarness();
        withSaveSlotComponent(uidoc);
        const outcome = applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "instantiate", component: "Save slot", id: "slot7", params: { slot: 7, mode: "save", "caption.key": "save.caption" } },
        ]), LABEL);
        expect(outcome.created).toEqual([expect.objectContaining({ id: "slot7" })]);
        expect(uidoc.getDocument().elements.slot7.extra?.componentLink).toEqual({
            componentId: "slotDef",
            linked: true,
            params: { slot: "7", mode: "save" },
            paramKeys: { caption: "save.caption" },
        });
    });

    it("changes a placed component's params with set, and skips a value it already holds", () => {
        const { uidoc } = createHarness();
        withSaveSlotComponent(uidoc);
        const target = { kind: "surface", surfaceId: "page" } as const;
        applyUiPatch(uidoc, target, readUiPatchOps([{ op: "instantiate", component: "slotDef", id: "slot1", params: { slot: "1" } }]), LABEL);
        applyUiPatch(uidoc, target, readUiPatchOps([{ op: "set", element: "slot1", params: { slot: "2", mode: "load" } }]), LABEL);
        expect((uidoc.getDocument().elements.slot1.extra?.componentLink as { params?: unknown } | undefined)?.params).toEqual({ slot: "2", mode: "load" });
        const again = applyUiPatch(uidoc, target, readUiPatchOps([{ op: "set", element: "slot1", params: { slot: "2" } }]), LABEL);
        expect(again.skipped).toHaveLength(1);
    });

    it("refuses a param the component does not declare, and params on a widget", () => {
        const { uidoc, snapshot } = createHarness();
        withSaveSlotComponent(uidoc);
        const before = snapshot();
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "instantiate", component: "slotDef", params: { slott: "7" } },
        ]), LABEL)).toThrow(expect.objectContaining({ code: "invalid_args", message: expect.stringMatching(/declares no param "slott"/) }));
        expect(snapshot()).toEqual(before);
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "box", params: { slot: "7" } },
        ]), LABEL)).toThrow(/not a placed component/);
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "instantiate", component: "slotDef", params: { "slot.key": "x" } },
        ]), LABEL)).toThrow(/not a text param/);
    });
});

describe("applyUiPatch element records", () => {
    it("takes `animation` as ui_show prints it, whole or dotted, and null takes it away", () => {
        const { uidoc } = createHarness();
        const target = { kind: "surface", surfaceId: "page" } as const;
        applyUiPatch(uidoc, target, readUiPatchOps([
            { op: "set", element: "box", props: { animation: { enter: "fade" } } },
        ]), LABEL);
        const animated = uidoc.getDocument().elements.box.animation;
        expect(animated).toBeDefined();
        expect(JSON.stringify(animated)).toContain("fade");
        expect(uidoc.getDocument().elements.box.props?.animation).toBeUndefined();
        expect(uidoc.getDocument().elements.box.extra?.animation).toBeUndefined();
        applyUiPatch(uidoc, target, readUiPatchOps([{ op: "set", element: "box", props: { animation: null } }]), LABEL);
        expect(uidoc.getDocument().elements.box.animation).toBeUndefined();
    });

    it("points `extra.animation` at `animation` instead of storing an extra nothing reads", () => {
        const { uidoc } = createHarness();
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "box", props: { "extra.animation": { enter: "fade" } } },
        ]), LABEL)).toThrow(/write `animation`/);
        expect(() => applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "box", props: { extra: { animation: {} } } },
        ]), LABEL)).toThrow(/write `animation`/);
    });

    it("keeps a Page widget's own `props.animation` a prop", () => {
        const target = element("t", "nl.frame", null, []);
        expect(routeUiPropsPatch(target, { "props.animation": { enter: "x" } })).toMatchObject({ props: { animation: { enter: "x" } }, element: {} });
    });
});

describe("applyUiPatch warnings", () => {
    it("warns about a container told to fill with an image and given none", () => {
        const { uidoc } = createHarness();
        const outcome = applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "box", props: { fillType: "image" } },
        ]), LABEL);
        expect(outcome.warnings).toEqual([expect.stringMatching(/box.*no imageFill/)]);
        const fine = applyUiPatch(uidoc, { kind: "surface", surfaceId: "page" }, readUiPatchOps([
            { op: "set", element: "box", props: { imageFill: { mode: "cover", assetId: "a" } } },
        ]), LABEL);
        expect(fine.warnings).toEqual([]);
    });
});

describe("assertUiRevision", () => {
    it("refuses a write against a page the author changed since the agent read it", () => {
        const { uidoc, context } = createHarness();
        const target = { kind: "surface" as const, surfaceId: "page" };
        const read = uidoc.getSurfaceContentRevision("page");
        expect(() => assertUiRevision(context as any, target, read)).not.toThrow();
        // An edit to another page does not make this one stale.
        uidoc.updateElementProps("otherText", { text: "Elsewhere" });
        expect(() => assertUiRevision(context as any, target, read)).not.toThrow();
        // The author's own edit to this page does.
        uidoc.updateElementProps("title", { text: "By hand" });
        expect(() => assertUiRevision(context as any, target, read)).toThrow(expect.objectContaining({ code: "stale_revision" }));
    });
});

describe("UIDocumentService.applyAgentMutation", () => {
    it("records an edit to one page on that page's stack, as one step", () => {
        const { uidoc, history, steps } = createHarness();
        uidoc.applyAgentMutation({ surfaceId: "page" }, LABEL, document => {
            document.elements.title.props = { ...document.elements.title.props, text: "One" };
            document.elements.box.layout = { ...document.elements.box.layout, x: 1 };
        });
        expect(steps(uiSurfaceHistoryScope("page"))).toBe(1);
        history.undo(uiSurfaceHistoryScope("page"));
        expect(uidoc.getDocument().elements.title.props?.text).toBe("Hello");
        expect(uidoc.getDocument().elements.box.layout.x).toBe(100);
    });

    it("records an edit across pages on the project's stack, as one step that undoes both", () => {
        const { uidoc, history, steps } = createHarness();
        uidoc.applyAgentMutation(null, LABEL, document => {
            document.elements.title.props = { ...document.elements.title.props, text: "A" };
            document.elements.otherText.props = { ...document.elements.otherText.props, text: "B" };
        });
        expect(steps(projectHistoryScope())).toBe(1);
        expect(history.undo(projectHistoryScope())).toBe(true);
        expect(uidoc.getDocument().elements.title.props?.text).toBe("Hello");
        expect(uidoc.getDocument().elements.otherText.props?.text).toBe("Other");
        expect(history.redo(projectHistoryScope())).toBe(true);
        expect(uidoc.getDocument().elements.otherText.props?.text).toBe("B");
    });

    it("takes a cross-page edit back with the graph of a widget it deleted, not an empty one", () => {
        const { uidoc, history, startBlueprint } = createBlueprintHarness();
        uidoc.applyAgentMutation(null, LABEL, document => {
            document.elements.root.childrenIds = document.elements.root.childrenIds.filter(id => id !== "start");
            delete document.elements.start;
            document.elements.otherText.props = { ...document.elements.otherText.props, text: "B" };
        });
        expect(startBlueprint()).toBeUndefined();

        expect(history.undo(projectHistoryScope())).toBe(true);
        expect(uidoc.getDocument().elements.start).toBeDefined();
        expect(uidoc.getDocument().elements.otherText.props?.text).toBe("Other");
        expect(startBlueprint()?.graphs.eventIds).toEqual(["click"]);

        expect(history.redo(projectHistoryScope())).toBe(true);
        expect(uidoc.getDocument().elements.start).toBeUndefined();
        expect(startBlueprint()).toBeUndefined();
        expect(history.undo(projectHistoryScope())).toBe(true);
        expect(startBlueprint()?.graphs.eventIds).toEqual(["click"]);
    });

    it("gives a widget a cross-page edit added back the graph the author wrote on it, on redo", () => {
        const { uidoc, history, local, graphDocument } = createBlueprintHarness();
        uidoc.applyAgentMutation(null, LABEL, document => {
            document.elements.extra = element("extra", "nl.button", "root", []);
            document.elements.root.childrenIds = [...document.elements.root.childrenIds, "extra"];
            document.elements.otherText.props = { ...document.elements.otherText.props, text: "B" };
        });
        const extraBlueprintId = local.getWidgetMainBlueprintId("page", "extra")!;
        expect(extraBlueprintId).toBeTruthy();
        local.ensureEventGraph(extraBlueprintId, "hover", "Written by hand");

        expect(history.undo(projectHistoryScope())).toBe(true);
        expect(uidoc.getDocument().elements.extra).toBeUndefined();
        expect(graphDocument.blueprintDocument.blueprints[extraBlueprintId]).toBeUndefined();

        expect(history.redo(projectHistoryScope())).toBe(true);
        expect(uidoc.getDocument().elements.extra).toBeDefined();
        expect(graphDocument.blueprintDocument.blueprints[extraBlueprintId]?.graphs.eventIds).toEqual(["hover"]);
    });
});
