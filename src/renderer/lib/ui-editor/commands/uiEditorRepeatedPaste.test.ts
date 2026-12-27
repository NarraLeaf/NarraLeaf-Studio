import { afterEach, describe, expect, it, vi } from "vitest";
import { UI_DOCUMENT_SCHEMA_VERSION, type UIDocument, type UIElement } from "@shared/types/ui-editor/document";
import type { UIElementSelection } from "@shared/types/ui-editor/selection";
import { BLUEPRINT_DOCUMENT_SCHEMA_VERSION } from "@shared/types/blueprint/schema";
import { Services } from "@/lib/workspace/services/services";
import { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import type { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";
import type { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import { clearUiEditorClipboard, setUiEditorClipboard } from "./uiEditorClipboard";
import { uiEditorPasteAfterSelection } from "./uiEditorCommands";

const SURFACE = "page";

function element(id: string, type: string, parentId: string | null, childrenIds: string[] = [], x = 0): UIElement {
    return { id, type, parentId, childrenIds, layout: { x, y: x, width: 200, height: 60 } };
}

function setup(elements: UIElement[]) {
    const initial: UIDocument = {
        schemaVersion: UI_DOCUMENT_SCHEMA_VERSION, id: "doc", name: "Doc", meta: {},
        surfaces: [{ id: SURFACE, name: "Page", host: "app", kind: "appSurface", designSize: { width: 1920, height: 1080 }, rootElementId: "root" }],
        elements: Object.fromEntries(elements.map(entry => [entry.id, entry])),
    };
    const document = new UIDocumentService();
    let nextId = 0;
    const blueprintDocument = { schemaVersion: BLUEPRINT_DOCUMENT_SCHEMA_VERSION, blueprints: {}, ownerRecords: {}, meta: {} };
    document.setContext({
        project: { resolve: (name: string) => name, getConfig: () => ({ projectPath: "D:/project" }) } as never,
        services: { get(id: Services) {
            if (id === Services.Uuid) {
                return { generate: () => `copy-${++nextId}` };
            }
            if (id === Services.LocalBlueprint) {
                return { applyBlueprintMutation: (mutate: (doc: unknown) => void) => mutate(blueprintDocument), getBlueprintDocument: () => blueprintDocument };
            }
            throw new Error(`Unexpected service ${id}`);
        } } as never,
        commandLineRun: false,
    });
    (document as unknown as { document: UIDocument }).document = initial;

    let selected: UIElementSelection = { editor: "ui", surfaceId: SURFACE, elementIds: [], primaryId: null } as never;
    const state = {
        setUIElementSelection: vi.fn((next: UIElementSelection) => { selected = next; }),
    } as unknown as UIEditorStateService;
    const select = (id: string) => {
        selected = { editor: "ui", surfaceId: SURFACE, elementIds: [id], primaryId: id };
    };
    const copy = (...ids: string[]) => {
        const doc = document.getDocument();
        setUiEditorClipboard(JSON.parse(JSON.stringify({
            v: 1,
            copyId: `copy-of-${ids.join("-")}`,
            sourceSurfaceId: SURFACE,
            topLevelElementIds: ids,
            elements: Object.fromEntries(ids.map(id => [id, doc.elements[id]])),
            widgetMainBlueprints: {},
            widgetValueBlueprints: {},
        })));
    };
    /** Ctrl+V: pastes and hands back the one element it made, which is then what is selected. */
    const paste = async (): Promise<UIElement> => {
        await uiEditorPasteAfterSelection(document, {} as LocalBlueprintService, state, SURFACE, selected);
        expect(selected.elementIds).toHaveLength(1);
        return document.getDocument().elements[selected.elementIds[0]];
    };
    return { select, copy, paste };
}

afterEach(() => {
    clearUiEditorClipboard();
});

describe("pressing Ctrl+V several times", () => {
    it("puts every copy of a button beside the last, each where it can be seen", async () => {
        const { select, copy, paste } = setup([
            element("root", "nl.root", null, ["start"]),
            element("start", "nl.button", "root", [], 100),
        ]);
        select("start");
        copy("start");

        const pasted = [await paste(), await paste(), await paste()];

        expect(pasted.map(entry => entry.parentId)).toEqual(["root", "root", "root"]);
        expect(pasted.map(entry => entry.layout.x)).toEqual([120, 140, 160]);
        expect(pasted.map(entry => entry.layout.y)).toEqual([120, 140, 160]);
    });

    it("keeps copies pasted into a container in that container", async () => {
        const { select, copy, paste } = setup([
            element("root", "nl.root", null, ["card", "shelf"]),
            element("card", "nl.container", "root", [], 40),
            element("shelf", "nl.container", "root"),
        ]);
        copy("card");
        select("shelf");

        const pasted = [await paste(), await paste(), await paste()];

        expect(pasted.map(entry => entry.parentId)).toEqual(["shelf", "shelf", "shelf"]);
        // The first keeps the place it was copied from; the ones after it step clear of it.
        expect(pasted.map(entry => entry.layout.x)).toEqual([40, 60, 80]);
    });

    it("puts a button pasted with another button selected beside that one", async () => {
        const { select, copy, paste } = setup([
            element("root", "nl.root", null, ["start", "quit", "icon"]),
            element("start", "nl.button", "root", [], 100),
            element("quit", "nl.button", "root", [], 400),
            element("icon", "nl.image", "root", [], 10),
        ]);
        copy("start");
        select("quit");
        expect((await paste()).parentId).toBe("root");

        // An icon still goes into the selected button, which is what a button takes children for.
        copy("icon");
        select("quit");
        expect((await paste()).parentId).toBe("quit");
    });
});
